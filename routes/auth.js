const express = require('express');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/User');
const { protect } = require('../middleware/auth');
const rateLimit = require('../middleware/rateLimit');

const router = express.Router();
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20 });
const ACCESS_TTL = '15m';
const REFRESH_TTL = '7d';
const REFRESH_COOKIE = 'js_refresh';
const shape = (u) => ({ _id: u._id, name: u.name, email: u.email, role: u.role });
const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
  path: '/api/auth',
  maxAge: 7 * 24 * 60 * 60 * 1000,
});
const clearRefreshCookie = (res) => res.clearCookie(REFRESH_COOKIE, {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
  path: '/api/auth',
});
const createAccessToken = (user) => jwt.sign(
  { id: user._id.toString(), type: 'access' },
  process.env.JWT_SECRET,
  { expiresIn: ACCESS_TTL, algorithm: 'HS256' }
);
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const safeEqual = (left, right) => {
  const a = Buffer.from(left || '', 'hex');
  const b = Buffer.from(right || '', 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const issueSession = async (user, res) => {
  const refreshToken = jwt.sign(
    { id: user._id.toString(), type: 'refresh', jti: crypto.randomUUID() },
    process.env.JWT_SECRET,
    { expiresIn: REFRESH_TTL, algorithm: 'HS256' }
  );
  user.refreshTokenHash = hashToken(refreshToken);
  await user.save();
  res.cookie(REFRESH_COOKIE, refreshToken, cookieOptions());
  return { token: createAccessToken(user), user: shape(user) };
};
const readCookie = (req, name) => {
  const pair = (req.headers.cookie || '').split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  if (!pair) return null;
  try { return decodeURIComponent(pair.slice(name.length + 1)); } catch { return null; }
};

// POST /api/auth/register (public registration is for citizens only)
router.post('/register', authLimiter, async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email and password are required' });
    }
    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }
    const normalizedEmail = String(email).trim().toLowerCase();
    if (await User.findOne({ email: normalizedEmail })) {
      return res.status(400).json({ message: 'Email is already registered' });
    }
    const user = await User.create({ name, email: normalizedEmail, password, role: 'citizen' });
    res.status(201).json(await issueSession(user, res));
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ message: 'Email is already registered' });
    res.status(500).json({ message: 'Unable to register account' });
  }
});

// POST /api/auth/login
router.post('/login', authLimiter, async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }
    const user = await User.findOne({ email: String(email).trim().toLowerCase() }).select('+password');
    if (!user || !(await user.matchPassword(password))) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }
    res.json(await issueSession(user, res));
  } catch {
    res.status(500).json({ message: 'Unable to log in' });
  }
});

// POST /api/auth/refresh rotates the one-time refresh token on every use.
router.post('/refresh', authLimiter, async (req, res) => {
  const token = readCookie(req, REFRESH_COOKIE);
  if (!token) return res.status(401).json({ message: 'Refresh session is missing' });
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    if (decoded.type !== 'refresh') throw new Error('Wrong token type');
    const user = await User.findById(decoded.id).select('+refreshTokenHash');
    if (!user || !user.refreshTokenHash || !safeEqual(hashToken(token), user.refreshTokenHash)) {
      clearRefreshCookie(res);
      return res.status(401).json({ message: 'Refresh session is invalid or already used' });
    }
    res.json(await issueSession(user, res));
  } catch {
    clearRefreshCookie(res);
    res.status(401).json({ message: 'Refresh session is invalid or expired' });
  }
});

router.post('/logout', async (req, res) => {
  const token = readCookie(req, REFRESH_COOKIE);
  if (token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
      if (decoded.type === 'refresh') {
        const user = await User.findById(decoded.id).select('+refreshTokenHash');
        if (user && user.refreshTokenHash && safeEqual(hashToken(token), user.refreshTokenHash)) {
          user.refreshTokenHash = undefined;
          await user.save();
        }
      }
    } catch { /* Expired tokens are cleared below. */ }
  }
  clearRefreshCookie(res);
  res.json({ message: 'Logged out' });
});

// GET /api/auth/me
router.get('/me', protect, (req, res) => res.json({ user: shape(req.user) }));

module.exports = router;
