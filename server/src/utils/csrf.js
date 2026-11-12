import crypto from 'crypto';

const CSRF_SECRET = process.env.CSRF_SECRET || process.env.JWT_SECRET || 'codesense-csrf-default-secret';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days in milliseconds

/**
 * Generates an HMAC-signed CSRF token: salt:timestamp:signature
 */
export function generateCsrfToken() {
  const salt = crypto.randomBytes(16).toString('hex');
  const timestamp = Date.now().toString(36);
  const payload = `${salt}:${timestamp}`;
  const signature = crypto
    .createHmac('sha256', CSRF_SECRET)
    .update(payload)
    .digest('hex');

  return `${payload}:${signature}`;
}

/**
 * Verifies that a CSRF token has a valid HMAC signature and has not expired.
 */
export function verifyCsrfToken(token) {
  if (!token || typeof token !== 'string') {
    return false;
  }

  const parts = token.split(':');
  if (parts.length !== 3) {
    return false;
  }

  const [salt, timestampStr, signature] = parts;
  const timestamp = parseInt(timestampStr, 36);

  if (isNaN(timestamp) || Date.now() - timestamp > MAX_AGE_MS || timestamp > Date.now() + 60000) {
    return false;
  }

  const payload = `${salt}:${timestampStr}`;
  const expectedSignature = crypto
    .createHmac('sha256', CSRF_SECRET)
    .update(payload)
    .digest('hex');

  const sigBuf = Buffer.from(signature, 'hex');
  const expBuf = Buffer.from(expectedSignature, 'hex');

  if (sigBuf.length !== expBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(sigBuf, expBuf);
}
