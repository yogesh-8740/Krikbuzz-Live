const express = require('express');
const bcrypt = require('bcryptjs');
const { signToken, requireAuth } = require('../middleware/auth');

function sanitizeUser(u) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
  };
}

function createAuthRouter({ store }) {
  const router = express.Router();

  router.post('/signup', async (req, res) => {
    try {
      const { email, password, name } = req.body || {};
      if (!email || !password || !name) {
        return res.status(400).json({ error: 'email, password, and name are required.' });
      }
      if (String(password).length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters.' });
      }
      const passwordHash = await bcrypt.hash(String(password), 10);
      // Role is ALWAYS 'fan' on public signup — server-enforced (M1)
      const user = await store.createUser({
        email: String(email),
        passwordHash,
        name: String(name),
        role: 'fan',
      });
      const token = signToken(user);
      return res.status(201).json({ token, user: sanitizeUser(user) });
    } catch (err) {
      if (err.code === 'DUPLICATE') {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }
      console.error('[Auth] signup error:', err);
      return res.status(500).json({ error: 'Failed to create account.' });
    }
  });

  router.post('/login', async (req, res) => {
    try {
      const { email, password } = req.body || {};
      if (!email || !password) {
        return res.status(400).json({ error: 'email and password are required.' });
      }
      const user = await store.findUserByEmail(String(email));
      if (!user) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }
      const valid = await bcrypt.compare(String(password), user.password_hash);
      if (!valid) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }
      const token = signToken(user);
      return res.json({ token, user: sanitizeUser(user) });
    } catch (err) {
      console.error('[Auth] login error:', err);
      return res.status(500).json({ error: 'Failed to log in.' });
    }
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}

module.exports = { createAuthRouter };
