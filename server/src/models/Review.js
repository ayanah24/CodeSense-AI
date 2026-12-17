import mongoose from 'mongoose';

const reviewSchema = new mongoose.Schema(
   {
      //ownership of repo
      userId: {
         type: mongoose.Schema.Types.ObjectId,
         ref: 'User',
         required: false,
         index: true,
      },

      //pr info
      prNumber: {
         type: Number,
         required: true
      },
      prTitle: {
         type: String,
         required: true
      },
      author: {
         type: String,
         required: true
      },
      repoName: {
         type: String,
         required: true
      },
      commitSha: {
         type: String,
         required: true
      },

      //Ai review output
      summary: {
         type: String,
         required: true
      },
      score: {
         overall: { type: Number, required: true, min: 0, max: 100 },
         security: { type: Number, required: true, min: 0, max: 100 },
         performance: { type: Number, required: true, min: 0, max: 100 },
         quality: { type: Number, required: true, min: 0, max: 100 },
         tests: { type: Number, default: null, min: 0, max: 100 },
      },
      issues: [
         {
            type: { type: String },
            severity: { type: String },
            file: { type: String },
            line: { type: String },
            title: { type: String },
            description: { type: String },
            fix: { type: String },
         },
      ],
      positives: [String],

      //job status
      status: {
         type: String,
         enum: ['pending', 'reviewed', 'failed', 'skipped'],
         default: 'pending',
      },
      passed: {
         type: Boolean,
         default: false,
      },

      failureReason: {
         type: String,
         enum: ['processing_failed'],
         default: undefined,
      },

      jobId: {
         type: String,
         required: true,
         unique: true,
         index: true,
      },

   },
   { timestamps: true }
);

const Review = mongoose.model('Review', reviewSchema);

export default Review;
