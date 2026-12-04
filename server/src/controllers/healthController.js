async function pingRedisWithTimeout(redisClient, timeoutMs = 2000) {
  let timer;
  try {
    await Promise.race([
      redisClient.ping(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Redis ping timeout')), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function checkDependencies({ mongooseClient, redisClient } = {}) {
  const checks = {};

  try {
    const m = mongooseClient || (await import('mongoose')).default;
    checks.mongodb = m.connection.readyState === 1 ? 'ok' : 'disconnected';
  } catch {
    checks.mongodb = 'error';
  }

  try {
    const r = redisClient || (await import('../config/redis.js')).default;
    await pingRedisWithTimeout(r);
    checks.redis = 'ok';
  } catch {
    checks.redis = 'error';
  }

  const allOk = checks.mongodb === 'ok' && checks.redis === 'ok';
  return { allOk, checks };
}

/**
 * Creates Express handlers for minimal public health status and
 * authenticated internal dependency health checks.
 */
export function createHealthHandlers(deps = {}) {
  const getPublicHealth = async (req, res) => {
    const { allOk } = await checkDependencies(deps);
    res.status(allOk ? 200 : 503).json({
      ok: allOk,
      status: allOk ? 'ok' : 'degraded',
    });
  };

  const getDetailedHealth = async (req, res) => {
    const { allOk, checks } = await checkDependencies(deps);
    const geminiKey = process.env.GEMINI_API_KEY;

    res.status(allOk ? 200 : 503).json({
      ok: allOk,
      status: allOk ? 'ok' : 'degraded',
      checks: {
        ...checks,
        integrations: {
          geminiConfigured: Boolean(geminiKey && geminiKey.length > 10),
          webhookConfigured: Boolean(process.env.WEBHOOK_URL),
        },
      },
    });
  };

  return { getPublicHealth, getDetailedHealth };
}

export const { getPublicHealth, getDetailedHealth } = createHealthHandlers();
