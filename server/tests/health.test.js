import { jest } from '@jest/globals';
import { internalHealthAuth } from '../src/middleware/internalHealthAuth.js';
import { createHealthHandlers } from '../src/controllers/healthController.js';

function mockReqRes(headers = {}) {
  const req = { headers };
  const res = {
    statusCode: 200,
    payload: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.payload = data;
      return this;
    },
  };
  const next = jest.fn();
  return { req, res, next };
}

describe('Health Endpoint Security & Handlers', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.clearAllMocks();
  });

  describe('internalHealthAuth Middleware', () => {
    test('fails closed (401) when no internal health token is configured', () => {
      delete process.env.INTERNAL_HEALTH_TOKEN;
      delete process.env.HEALTH_CHECK_TOKEN;

      const { req, res, next } = mockReqRes({ 'x-health-token': 'anything' });
      internalHealthAuth(req, res, next);

      expect(res.statusCode).toBe(401);
      expect(res.payload).toEqual({ error: 'Unauthorized' });
      expect(next).not.toHaveBeenCalled();
    });

    test('rejects request with missing token', () => {
      process.env.INTERNAL_HEALTH_TOKEN = 'super-internal-secret';

      const { req, res, next } = mockReqRes({});
      internalHealthAuth(req, res, next);

      expect(res.statusCode).toBe(401);
      expect(next).not.toHaveBeenCalled();
    });

    test('rejects request with invalid token', () => {
      process.env.INTERNAL_HEALTH_TOKEN = 'super-internal-secret';

      const { req, res, next } = mockReqRes({ 'x-health-token': 'wrong-secret' });
      internalHealthAuth(req, res, next);

      expect(res.statusCode).toBe(401);
      expect(next).not.toHaveBeenCalled();
    });

    test('allows valid x-health-token header', () => {
      process.env.INTERNAL_HEALTH_TOKEN = 'super-internal-secret';

      const { req, res, next } = mockReqRes({
        'x-health-token': 'super-internal-secret',
      });
      internalHealthAuth(req, res, next);

      expect(next).toHaveBeenCalled();
    });

    test('allows valid Authorization Bearer token', () => {
      process.env.HEALTH_CHECK_TOKEN = 'bearer-internal-secret';

      const { req, res, next } = mockReqRes({
        authorization: 'Bearer bearer-internal-secret',
      });
      internalHealthAuth(req, res, next);

      expect(next).toHaveBeenCalled();
    });
  });

  describe('Public Health Endpoint (GET /api/health)', () => {
    test('returns minimal 200 status without leaking secrets or dependency details', async () => {
      process.env.GEMINI_API_KEY = 'AIzaSyTestKeyLongEnough123';
      process.env.WEBHOOK_URL = 'https://internal.example.com/webhook';

      const { getPublicHealth } = createHealthHandlers({
        mongooseClient: { connection: { readyState: 1 } },
        redisClient: { ping: jest.fn().mockResolvedValue('PONG') },
      });

      const { req, res } = mockReqRes();
      await getPublicHealth(req, res);

      expect(res.statusCode).toBe(200);
      expect(res.payload).toEqual({ ok: true, status: 'ok' });
      expect(res.payload.checks).toBeUndefined();
      expect(JSON.stringify(res.payload)).not.toContain('webhook');
      expect(JSON.stringify(res.payload)).not.toContain('gemini');
    });

    test('returns minimal 503 degraded status without leaking internal errors', async () => {
      const { getPublicHealth } = createHealthHandlers({
        mongooseClient: { connection: { readyState: 0 } },
        redisClient: {
          ping: jest.fn().mockRejectedValue(new Error('ECONNREFUSED 10.0.0.5:6379')),
        },
      });

      const { req, res } = mockReqRes();
      await getPublicHealth(req, res);

      expect(res.statusCode).toBe(503);
      expect(res.payload).toEqual({ ok: false, status: 'degraded' });
      expect(JSON.stringify(res.payload)).not.toContain('ECONNREFUSED');
      expect(JSON.stringify(res.payload)).not.toContain('10.0.0.5');
    });
  });

  describe('Detailed Health Endpoint (GET /api/health/details)', () => {
    test('returns dependency statuses and boolean integration flags without raw URLs or key lengths', async () => {
      process.env.GEMINI_API_KEY = 'AIzaSyTestKeyLongEnough123';
      process.env.WEBHOOK_URL = 'https://secret-internal-host.example.com/webhook';

      const { getDetailedHealth } = createHealthHandlers({
        mongooseClient: { connection: { readyState: 1 } },
        redisClient: { ping: jest.fn().mockResolvedValue('PONG') },
      });

      const { req, res } = mockReqRes();
      await getDetailedHealth(req, res);

      expect(res.statusCode).toBe(200);
      expect(res.payload).toEqual({
        ok: true,
        status: 'ok',
        checks: {
          mongodb: 'ok',
          redis: 'ok',
          integrations: {
            geminiConfigured: true,
            webhookConfigured: true,
          },
        },
      });
      expect(JSON.stringify(res.payload)).not.toContain('secret-internal-host');
    });

    test('returns 503 with safe error status when dependencies fail', async () => {
      delete process.env.GEMINI_API_KEY;
      delete process.env.WEBHOOK_URL;

      const { getDetailedHealth } = createHealthHandlers({
        mongooseClient: { connection: { readyState: 0 } },
        redisClient: {
          ping: jest.fn().mockRejectedValue(new Error('sensitive redis host')),
        },
      });

      const { req, res } = mockReqRes();
      await getDetailedHealth(req, res);

      expect(res.statusCode).toBe(503);
      expect(res.payload).toEqual({
        ok: false,
        status: 'degraded',
        checks: {
          mongodb: 'disconnected',
          redis: 'error',
          integrations: {
            geminiConfigured: false,
            webhookConfigured: false,
          },
        },
      });
      expect(JSON.stringify(res.payload)).not.toContain('sensitive redis host');
    });
  });
});
