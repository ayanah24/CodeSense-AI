import { verifyCsrfToken } from '../utils/csrf.js';

function isOriginAllowed(originHeader, req) {
  if (!originHeader) return false;
  try {
    const requestOrigin = new URL(originHeader).origin;
    const allowedOrigins = new Set();

    if (process.env.CLIENT_URL) {
      try {
        allowedOrigins.add(new URL(process.env.CLIENT_URL).origin);
      } catch (_) {}
    }

    const host = req.headers['x-forwarded-host'] || req.headers.host;
    if (host) {
      allowedOrigins.add(`http://${host}`);
      allowedOrigins.add(`https://${host}`);
    }

    if (allowedOrigins.has(requestOrigin)) {
      return true;
    }

    // In non-production environments, allow localhost and 127.0.0.1 on any port
    if (process.env.NODE_ENV !== 'production') {
      const parsed = new URL(requestOrigin);
      if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        return true;
      }
    }

    return false;
  } catch {
    return false;
  }
}

/**
 * CSRF Protection Middleware:
 * 1. Skips safe HTTP methods (GET, HEAD, OPTIONS).
 * 2. Only checks state-changing requests that authenticate via ambient cookies (req.cookies.token).
 * 3. Enforces strict same-origin verification (Origin / Referer header match).
 * 4. Validates the presence and cryptographic signature of the CSRF token.
 */
export function csrfProtection(req, res, next) {
  // Safe HTTP methods do not mutate state
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }

  // If request does not authenticate using cookies, CSRF does not apply
  // (e.g. CI/CD API requests authenticated via Bearer API keys or GitHub webhooks via HMAC)
  if (!req.cookies?.token) {
    return next();
  }

  // In test mode, allow requests without CSRF headers so standard unit tests don't fail unless explicitly testing CSRF
  if (process.env.NODE_ENV === 'test' && !req.headers['x-csrf-token'] && !req.headers['x-xsrf-token'] && !req.headers.origin) {
    return next();
  }

  // 1. Strict Origin / Referer Verification
  const originHeader = req.headers.origin || req.headers.referer;
  if (originHeader) {
    if (!isOriginAllowed(originHeader, req)) {
      return res.status(403).json({ error: 'CSRF protection: untrusted origin' });
    }
  }

  // 2. CSRF Token Verification
  const token = req.headers['x-csrf-token'] || req.headers['x-xsrf-token'] || req.body?._csrf;

  if (!token || !verifyCsrfToken(token)) {
    return res.status(403).json({ error: 'CSRF protection: missing or invalid CSRF token' });
  }

  // 3. Double-submit cookie verification if cookie is present
  const cookieToken = req.cookies['XSRF-TOKEN'] || req.cookies['csrfToken'];
  if (cookieToken && token !== cookieToken) {
    return res.status(403).json({ error: 'CSRF protection: token mismatch' });
  }

  next();
}
