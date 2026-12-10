import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

const mockAdd = jest.fn();
const mockGetJob = jest.fn();
const mockReviewFindOne = jest.fn();

jest.unstable_mockModule('../src/middleware/apiKeyAuth.js', () => ({
  apiKeyAuth: (req, res, next) => {
    req.user = { userId: req.headers['x-test-user'] || 'user-alice' };
    next();
  },
}));

jest.unstable_mockModule('../src/queues/reviewQueue.js', () => ({
  default: {
    add: mockAdd,
    getJob: mockGetJob,
  },
}));

jest.unstable_mockModule('../src/models/Review.js', () => ({
  default: {
    findOne: mockReviewFindOne,
  },
}));

const { default: reviewApiRoutes } = await import('../src/routes/reviewApiRoutes.js');

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/review', reviewApiRoutes);
  return app;
}

describe('Review API job ownership & polling', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockReviewFindOne.mockResolvedValue(null);
  });

  test('POST /api/v1/review stores caller userId in queued job data', async () => {
    mockAdd.mockResolvedValue({ id: 'job-123' });
    const app = createTestApp();

    const res = await request(app)
      .post('/api/v1/review')
      .set('x-test-user', 'user-alice')
      .send({ diff: 'diff --git a/a.js b/a.js\n+const x = 1;', repoName: 'alice/repo' });

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ jobId: 'job-123', status: 'queued' });
    expect(mockAdd).toHaveBeenCalledWith(
      'review-job',
      expect.objectContaining({
        userId: 'user-alice',
        source: 'api',
        repoName: 'alice/repo',
      })
    );
  });

  test('GET /api/v1/review/:jobId returns queue state when queued job belongs to caller', async () => {
    mockGetJob.mockResolvedValue({
      data: { userId: 'user-alice' },
      getState: jest.fn().mockResolvedValue('active'),
    });
    const app = createTestApp();

    const res = await request(app)
      .get('/api/v1/review/job-123')
      .set('x-test-user', 'user-alice');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ jobId: 'job-123', status: 'active' });
  });

  test('GET /api/v1/review/:jobId rejects polling a queued job owned by another user', async () => {
    mockGetJob.mockResolvedValue({
      data: { userId: 'user-bob' },
      getState: jest.fn().mockResolvedValue('active'),
    });
    const app = createTestApp();

    const res = await request(app)
      .get('/api/v1/review/job-123')
      .set('x-test-user', 'user-alice');

    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/Job not found/i);
  });

  test('GET /api/v1/review/:jobId rejects queued job with missing owner userId', async () => {
    mockGetJob.mockResolvedValue({
      data: {},
      getState: jest.fn().mockResolvedValue('waiting'),
    });
    const app = createTestApp();

    const res = await request(app)
      .get('/api/v1/review/job-123')
      .set('x-test-user', 'user-alice');

    expect(res.status).toBe(404);
  });

  test('GET /api/v1/review/:jobId returns 404 when job does not exist', async () => {
    mockGetJob.mockResolvedValue(null);
    const app = createTestApp();

    const res = await request(app)
      .get('/api/v1/review/missing-job')
      .set('x-test-user', 'user-alice');

    expect(res.status).toBe(404);
  });
});
