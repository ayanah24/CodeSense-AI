import { jest } from '@jest/globals';
import { generateCsrfToken, verifyCsrfToken } from '../src/utils/csrf.js';
import { csrfProtection } from '../src/middleware/csrfProtection.js';

describe('CSRF Utilities and Middleware', () => {
  beforeAll(() => {
    process.env.JWT_SECRET = 'test-jwt-secret-key-for-csrf';
    process.env.CLIENT_URL = 'http://localhost:5173';
  });

  describe('Token Generation and Verification', () => {
    test('generates and verifies valid token', () => {
      const token = generateCsrfToken();
      expect(typeof token).toBe('string');
      expect(token.split(':').length).toBe(3);
      expect(verifyCsrfToken(token)).toBe(true);
    });

    test('rejects tampered token', () => {
      const token = generateCsrfToken();
      const parts = token.split(':');
      const tampered = `${parts[0]}:${parts[1]}:${parts[2].slice(0, -2)}ff`;
      expect(verifyCsrfToken(tampered)).toBe(false);
    });

    test('rejects invalid or malformed tokens', () => {
      expect(verifyCsrfToken('')).toBe(false);
      expect(verifyCsrfToken(null)).toBe(false);
      expect(verifyCsrfToken('random-string')).toBe(false);
      expect(verifyCsrfToken('a:b')).toBe(false);
    });
  });

  describe('csrfProtection Middleware', () => {
    function mockReqRes(options = {}) {
      const req = {
        method: options.method || 'GET',
        cookies: options.cookies || {},
        headers: options.headers || {},
        body: options.body || {},
      };
      const res = {
        statusCode: 200,
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(payload) {
          this.payload = payload;
          return this;
        },
      };
      const next = jest.fn();
      return { req, res, next };
    }

    test('allows safe HTTP methods (GET, HEAD, OPTIONS) without tokens', () => {
      const { req, res, next } = mockReqRes({
        method: 'GET',
        cookies: { token: 'mock-session-cookie' },
      });
      csrfProtection(req, res, next);
      expect(next).toHaveBeenCalled();
    });

    test('allows requests that do not use cookie authentication (e.g. API keys)', () => {
      const { req, res, next } = mockReqRes({
        method: 'POST',
        headers: { authorization: 'Bearer csk_live_12345' },
      });
      csrfProtection(req, res, next);
      expect(next).toHaveBeenCalled();
    });

    test('blocks cookie-authenticated state-changing request without CSRF token', () => {
      const { req, res, next } = mockReqRes({
        method: 'POST',
        cookies: { token: 'mock-session-cookie' },
        headers: {
          origin: 'http://localhost:5173',
          'x-csrf-token': '', // empty token
        },
      });
      csrfProtection(req, res, next);
      expect(res.statusCode).toBe(403);
      expect(res.payload.error).toMatch(/CSRF/i);
      expect(next).not.toHaveBeenCalled();
    });

    test('blocks cookie-authenticated state-changing request with untrusted origin', () => {
      const token = generateCsrfToken();
      const { req, res, next } = mockReqRes({
        method: 'POST',
        cookies: { token: 'mock-session-cookie' },
        headers: {
          origin: 'https://evil-hacker.com',
          'x-csrf-token': token,
        },
      });
      csrfProtection(req, res, next);
      expect(res.statusCode).toBe(403);
      expect(res.payload.error).toMatch(/untrusted origin/i);
      expect(next).not.toHaveBeenCalled();
    });

    test('passes cookie-authenticated state-changing request with valid token and origin', () => {
      const token = generateCsrfToken();
      const { req, res, next } = mockReqRes({
        method: 'POST',
        cookies: {
          token: 'mock-session-cookie',
          'XSRF-TOKEN': token,
        },
        headers: {
          origin: 'http://localhost:5173',
          'x-csrf-token': token,
        },
      });
      csrfProtection(req, res, next);
      expect(next).toHaveBeenCalled();
      expect(res.statusCode).toBe(200);
    });

    test('passes when token is provided via x-xsrf-token (Axios standard)', () => {
      const token = generateCsrfToken();
      const { req, res, next } = mockReqRes({
        method: 'DELETE',
        cookies: {
          token: 'mock-session-cookie',
          'XSRF-TOKEN': token,
        },
        headers: {
          origin: 'http://localhost:5173',
          'x-xsrf-token': token,
        },
      });
      csrfProtection(req, res, next);
      expect(next).toHaveBeenCalled();
    });
  });
});
