import express from 'express';
import passport from 'passport';
import { signToken, SESSION_TTL } from '../utils/jwt.js';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { generateCsrfToken } from '../utils/csrf.js';
import redisConnection from '../config/redis.js';
import User from '../models/User.js';

const router = express.Router();

router.get('/github',
  passport.authenticate('github', { session: false })
);

router.get('/github/callback',
  passport.authenticate('github', {
    session: false,
    failureRedirect: `${process.env.CLIENT_URL}/login?error=oauth_failed`,
  }),
  async (req, res) => {
    try {
      const user = req.user;

      const { token, jti } = signToken({
        userId: user._id.toString(),
        role: user.role,
      });

      // ioredis syntax — EX as separate argument
      await redisConnection.set(
        `session:${jti}`,
        user._id.toString(),
        'EX',
        SESSION_TTL
      );

      res.cookie('token', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: SESSION_TTL * 1000,
      });

      const csrfToken = generateCsrfToken();
      res.cookie('XSRF-TOKEN', csrfToken, {
        httpOnly: false,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: SESSION_TTL * 1000,
      });

      res.redirect(`${process.env.CLIENT_URL}/dashboard`);

    } catch (err) {
      console.error('Callback error:', err);
      res.redirect(`${process.env.CLIENT_URL}/login?error=server_error`);
    }
  }
);

//get /auth/token for socket connection
router.get('/token', authMiddleware, (req, res) => {
  const token = req.cookies?.token;
  res.json({ token });
});


// GET /auth/csrf-token: issue CSRF token and set XSRF-TOKEN cookie
router.get('/csrf-token', (req, res) => {
  const csrfToken = generateCsrfToken();
  res.cookie('XSRF-TOKEN', csrfToken, {
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: SESSION_TTL * 1000,
  });
  res.json({ csrfToken });
});

router.post('/logout', authMiddleware, async (req, res) => {
  try {
    await redisConnection.del(`session:${req.user.jti}`);
    res.clearCookie('token');
    res.clearCookie('XSRF-TOKEN');
    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Logout failed' });
  }
});

router.get('/me', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select(
      'username displayName avatarUrl role email'
    );
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const csrfToken = generateCsrfToken();
    res.cookie('XSRF-TOKEN', csrfToken, {
      httpOnly: false,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: SESSION_TTL * 1000,
    });

    res.json({
      userId: user._id.toString(),
      username: user.username,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      role: user.role,
      email: user.email,
      csrfToken,
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch user' });
  }
});

export default router;
