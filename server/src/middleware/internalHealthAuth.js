import crypto from 'crypto';

function timingSafeTokenMatch(provided, expected) {
  const providedHash = crypto.createHash('sha256').update(provided).digest();
  const expectedHash = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(providedHash, expectedHash);
}

/**
 * Protects internal operational endpoints (e.g. detailed dependency health)
 * using a configured secret token via `x-health-token` or `Authorization: Bearer`.
 * Fails closed when no internal token is configured.
 */
export function internalHealthAuth(req, res, next) {
  const expectedToken =
    process.env.INTERNAL_HEALTH_TOKEN || process.env.HEALTH_CHECK_TOKEN;

  if (!expectedToken) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const headerToken = req.headers['x-health-token'];
  const authHeader = req.headers.authorization;
  const bearerToken =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : null;

  const providedToken =
    (typeof headerToken === 'string' && headerToken.trim()) || bearerToken;

  if (!providedToken || !timingSafeTokenMatch(providedToken, expectedToken)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  next();
}
