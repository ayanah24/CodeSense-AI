import { Worker } from 'bullmq';
import { createRedisConnection } from '../config/redis.js';
import { fetchPRDiff, postPRComment, setStatusCheck } from '../services/githubService.js';
import { parseDiff, formatDiffForLLM } from '../services/diffParser.js';
import connectMongoDB from '../config/mongodb.js';
import Review from '../models/Review.js';
import Repo from '../models/Repo.js';
import User from '../models/User.js';
import 'dotenv/config';
import { searchSimilarChunks } from '../services/pineconeService.js';
import { reviewGraph } from '../agents/graph.js';
import { validateReview } from '../schemas/reviewSchema.js';

await connectMongoDB();

const publisher = createRedisConnection();

function formatRagContext(codebaseContext) {
  if (!codebaseContext || codebaseContext.length === 0) {
    return "No relevant context found.";
  }
  return codebaseContext
    .map(
      (chunk) =>
        `--- ${chunk.filePath} (lines ${chunk.startLine}-${chunk.endLine}) ---\n${chunk.content}`
    )
    .join('\n\n');
}

function failedReviewData(job) {
  const isApiReview = job.data?.source === 'api';

  return {
    userId: job.data?.userId,
    prNumber: isApiReview ? 0 : (job.data?.prNumber ?? 0),
    prTitle: isApiReview ? (job.data?.repoName || 'API Review') : (job.data?.prTitle || 'Pull request review'),
    author: isApiReview ? 'api' : (job.data?.author || 'unknown'),
    repoName: job.data?.repoName || (isApiReview ? 'N/A' : 'unknown'),
    commitSha: isApiReview ? 'N/A' : (job.data?.commitSha || 'unknown'),
    summary: 'Review processing failed. Please retry the review later.',
    score: { overall: 0, security: 0, performance: 0, quality: 0, tests: null },
    issues: [],
    positives: [],
    status: 'failed',
    passed: false,
    failureReason: 'processing_failed',
    jobId: String(job.id),
  };
}

async function persistFailedReview(job) {
  const existingReview = await Review.exists({ jobId: String(job.id) });
  if (existingReview) return;

  try {
    await Review.create(failedReviewData(job));
    console.log(`Saved failed review for job ${job.id}`);
  } catch (error) {
    if (error?.code !== 11000) {
      console.error(`Failed to persist failed review for job ${job.id}:`, error.message);
    }
  }
}

const worker = new Worker(
  'code-review',

  async (job) => {
    const { prNumber, prTitle, author, diffUrl, repoName, commitSha, source, diff: providedDiff } = job.data;
    const isApiReview = source === 'api';

    console.log(`\n=============================`);
    console.log(`Worker picked job: ${job.id}`);
    console.log(`PR #${prNumber} - "${prTitle}"`);
    console.log(`Repo: ${repoName} | Author: ${author}`);
    console.log(`=============================\n`);

    // Webhook jobs must use the connected repository owner's GitHub token.
    // API jobs contain their own diff and never call GitHub.
    let repo = null;
    let encryptedGitHubToken = null;
    if (!isApiReview) {
      const { repoId, githubRepoId, userId } = job.data;
      if (!repoId || !githubRepoId || !userId) {
        throw new Error('Webhook job is missing connected repository identity');
      }

      // Re-check the repository at execution time. It may have been
      // disconnected after the webhook was accepted but before the worker ran.
      repo = await Repo.findOne({
        _id: repoId,
        githubRepoId,
        userId,
        isActive: true,
      });
      if (!repo) {
        throw new Error('Connected repository not found or inactive');
      }

      const repoOwner = await User.findById(repo.userId).select('+githubAccessToken');
      if (!repoOwner?.githubAccessToken) {
        throw new Error('Repository owner GitHub token is unavailable');
      }

      encryptedGitHubToken = repoOwner.githubAccessToken;
    }

    // Step 1 — Fetch raw diff from GitHub
    console.log('Step 1: Getting diff...');
    await job.updateProgress(10);

    let rawDiff;
    if (isApiReview && providedDiff) {
      console.log('Using diff provided directly via API');
      rawDiff = providedDiff;
    } else {
      console.log('Fetching diff from GitHub...');
      rawDiff = await fetchPRDiff(diffUrl, encryptedGitHubToken);
    }
    console.log('Diff ready');

    // Step 2 — Parse diff into clean format
    console.log('Step 2: Parsing diff...');
    await job.updateProgress(25);
    const parsedFiles = parseDiff(rawDiff);
    console.log(`Parsed ${parsedFiles.length} changed files`);

    // If no meaningful changes — skip review
    if (parsedFiles.length === 0) {
      console.log('No reviewable changes found — skipping');
      return { prNumber, repoName, status: 'skipped', reason: 'no changes' };
    }

    // Log what files changed
    parsedFiles.forEach((f) => {
      console.log(`  - ${f.filename} (${f.changes.length} changes)`);
    });

    // Step 3 — Format diff for LLM prompt
    console.log('Step 3: Formatting diff for prompt...');
    await job.updateProgress(40);
    const formattedDiff = formatDiffForLLM(parsedFiles);

    // Step 3.5 — Look up an authorized repository for RAG context.
    // API callers may supply a repo name, so that lookup is scoped to the
    // API key owner. Webhook jobs already loaded their connected repository.
    console.log('Looking up authorized repository...');
    if (isApiReview) {
      const repoLookup = repoName
        ? { repoName, userId: job.data.userId, isActive: true }
        : null;
      repo = repoLookup ? await Repo.findOne(repoLookup) : null;
    }
    const reviewOwnerId = isApiReview ? job.data.userId : repo.userId;

    if (!repo) {
      console.log(`No authorized repository found for ${repoName ?? 'this API review'} — reviewing without context`);
    } else {
      console.log(`Repo owner found — userId: ${repo.userId}`);
    }

    // Step 3.6 — RAG: search pinecone for relevant codebase context
    console.log('Step 3.6: Searching codebase context from Pinecone...');
    let codebaseContext = [];
    if (repo) {
      try {
        codebaseContext = await searchSimilarChunks(
          repo._id.toString(),
          formattedDiff,
          5
        );
        console.log(`Found ${codebaseContext.length} relevant chunks from codebase`);
      } catch (err) {
        console.warn('Pinecone search failed — reviewing without context:', err.message);
        codebaseContext = [];
      }
    }

    // Step 4 — Run the review graph (classify -> conditional review ->aggregate)
    console.log('Step 4: Running review graph...');
    await job.updateProgress(60);

    const ragContextString = formatRagContext(codebaseContext);

    const graphResult = await reviewGraph.invoke({
      diff: formattedDiff,
      ragContext: ragContextString,
    });

    const review = validateReview(graphResult.finalReview);
    console.log(`Review completed — diffType: ${graphResult.diffType}`);

    //Save review to MongoDB
    console.log('Saving review to MongoDB...');
    const savedReview = await Review.create({
      userId: reviewOwnerId,
      prNumber: source === 'api' ? 0 : prNumber,
      prTitle: source === 'api' ? (repoName || 'API Review') : prTitle,
      author: source === 'api' ? 'api' : author,
      repoName: source === 'api' ? (repoName || 'N/A') : repoName,
      commitSha: source === 'api' ? 'N/A' : commitSha,
      summary: review.summary,
      score: review.score,
      issues: review.issues,
      positives: review.positives,
      status: 'reviewed',
      passed: review.score.overall >= 70,
      jobId: job.id,
    });
    console.log(`Review saved to MongoDB — ID: ${savedReview._id}`);

    // Publish only to the job owner. For API jobs, this is the API-key owner;
    // for webhook jobs, it is the owner of the connected repository.
    if (reviewOwnerId) {
      const payload = JSON.stringify({
        userId: reviewOwnerId.toString(),
        review: {
          _id: savedReview._id,
          prNumber: savedReview.prNumber,
          prTitle: savedReview.prTitle,
          author: savedReview.author,
          repoName: savedReview.repoName,
          score: savedReview.score,
          passed: savedReview.passed,
          status: savedReview.status,
          createdAt: savedReview.createdAt,
        },
      });

      await publisher.publish('review:complete', payload);
      console.log(`Published review:complete for userId: ${reviewOwnerId}`);
    }

    //step 5 - post comment on github pr
    console.log('Step 5: Posting review comment on GitHub...');
    await job.updateProgress(75);
    if (source !== 'api') {
      await postPRComment(repoName, prNumber, review, encryptedGitHubToken);
      console.log('Review comment posted successfully');
    } else {
      console.log('API-triggered job — skipping GitHub comment');
    }

    //step 6 - set merge gate status check
    console.log('Step 6: Setting merge gate status check...');
    await job.updateProgress(90);
    if (source !== 'api') {
      await setStatusCheck(repoName, commitSha, review.score.overall, encryptedGitHubToken);
      console.log('Status check set');
    } else {
      console.log('API-triggered job — skipping GitHub status check');
    }

    //print review summary and scores to console
    await job.updateProgress(100);
    console.log('\n========== AI REVIEW ==========');
    console.log(`Summary: ${review.summary}`);
    console.log(`\nScores:`);
    console.log(`  Overall:     ${review.score.overall}/100`);
    console.log(`  Security:    ${review.score.security}/100`);
    console.log(`  Performance: ${review.score.performance}/100`);
    console.log(`  Quality:     ${review.score.quality}/100`);
    console.log(`  Tests:       ${review.score.tests}/100`);

    if (review.issues.length === 0) {
      console.log('\nNo issues found!');
    } else {
      console.log(`\nIssues (${review.issues.length}):`);
      review.issues.forEach((issue, i) => {
        const emoji =
          issue.severity === 'critical' ? '🔴' :
            issue.severity === 'warning' ? '🟡' : '💡';
        console.log(`  ${emoji} ${issue.severity.toUpperCase()} — ${issue.title}`);
        console.log(`     File: ${issue.file} : Line ${issue.line}`);
        console.log(`     ${issue.description}`);
        console.log(`     Fix: ${issue.fix}`);
      });
    }

    if (review.positives && review.positives.length > 0) {
      console.log('\nPositives:');
      review.positives.forEach((p) => console.log(`  ✅ ${p}`));
    }

    console.log('================================\n');

    await job.updateProgress(100);

    return {
      prNumber,
      repoName,
      status: 'reviewed',
      score: review.score.overall,
      issueCount: review.issues.length,
      reviewedAt: new Date().toISOString(),
    };
  },

  {
    connection: createRedisConnection(),
    concurrency: 5,
    limiter: {
      max: 10,
      duration: 60000,
    },
  }
);

//Event listeners 
worker.on('completed', (job, result) => {
  console.log(`✅ Job ${job.id} completed — Score: ${result.score}/100`);
});

worker.on('failed', async (job, err) => {
  console.error(`❌ Job ${job.id} failed: ${err.message}`);
  console.error(`Attempts: ${job.attemptsMade} of ${job.opts.attempts}`);

  if (job.attemptsMade >= (job.opts.attempts ?? 1)) {
    await persistFailedReview(job);
  }
});

worker.on('progress', (job, progress) => {
  console.log(`⏳ Progress: ${progress}%`);
});

worker.on('error', (err) => {
  console.error('Worker error:', err.message);
});

console.log('Review Worker started — waiting for jobs...\n');

export default worker;
