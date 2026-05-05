const express = require('express');
const bcrypt = require('bcryptjs');
const { User } = require('../models/db');
const { generateToken } = require('../middleware/auth');
const router = express.Router();

router.get('/login', (req, res) => res.render('auth/login', { error: null }));

router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email });
  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.render('auth/login', { error: 'Invalid email or password.' });
  }
  const token = generateToken(user);
  res.cookie('token', token, { httpOnly: true, maxAge: 8 * 60 * 60 * 1000 });
  return res.redirect(user.role === 'admin' ? '/admin' : '/dashboard');
});

router.get('/register', (req, res) => res.render('auth/register', { error: null }));

router.post('/register', async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password)
    return res.render('auth/register', { error: 'All fields are required.' });
  const existing = await User.findOne({ email });
  if (existing)
    return res.render('auth/register', { error: 'Email already registered.' });
  const hashed = bcrypt.hashSync(password, 10);
  await User.create({ name, email, password: hashed, role: 'student' });
  res.redirect('/login');
});

router.get('/logout', (req, res) => {
  res.clearCookie('token');
  res.redirect('/login');
});

module.exports = router;
