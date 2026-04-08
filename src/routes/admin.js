const express = require('express');
const { getDb } = require('../models/db');
const { authenticate, requireAdmin } = require('../middleware/auth');
const router = express.Router();

router.use(authenticate, requireAdmin);

router.get('/', async (req, res) => {
  const db = await getDb();
  const tests = await db.all(`
    SELECT t.*, u.name as creator_name,
    (SELECT COUNT(*) FROM questions WHERE test_id = t.id) as question_count,
    (SELECT COUNT(*) FROM attempts WHERE test_id = t.id AND status = 'completed') as attempt_count
    FROM tests t JOIN users u ON t.created_by = u.id ORDER BY t.created_at DESC
  `);
  const row = await db.get("SELECT COUNT(*) as c FROM users WHERE role = 'student'");
  res.render('admin/dashboard', { user: req.user, tests, userCount: row.c });
});

router.get('/test/new', (req, res) => res.render('admin/test-form', { user: req.user, test: null, error: null }));

router.post('/test/new', async (req, res) => {
  const { title, description, duration_minutes, pass_score } = req.body;
  if (!title || !duration_minutes)
    return res.render('admin/test-form', { user: req.user, test: null, error: 'Title and duration are required.' });
  const db = await getDb();
  const result = await db.run(
    'INSERT INTO tests (title, description, duration_minutes, pass_score, created_by) VALUES (?, ?, ?, ?, ?)',
    title, description, parseInt(duration_minutes), parseInt(pass_score) || 60, req.user.id
  );
  res.redirect(`/admin/test/${result.lastID}/questions`);
});

router.get('/test/:id/edit', async (req, res) => {
  const db = await getDb();
  const test = await db.get('SELECT * FROM tests WHERE id = ?', req.params.id);
  if (!test) return res.render('error', { message: 'Test not found.' });
  res.render('admin/test-form', { user: req.user, test, error: null });
});

router.post('/test/:id/edit', async (req, res) => {
  const { title, description, duration_minutes, pass_score, is_active } = req.body;
  const db = await getDb();
  await db.run(
    'UPDATE tests SET title = ?, description = ?, duration_minutes = ?, pass_score = ?, is_active = ? WHERE id = ?',
    title, description, parseInt(duration_minutes), parseInt(pass_score), is_active ? 1 : 0, req.params.id
  );
  res.redirect('/admin');
});

router.post('/test/:id/delete', async (req, res) => {
  const db = await getDb();
  await db.run('DELETE FROM tests WHERE id = ?', req.params.id);
  res.redirect('/admin');
});

router.get('/test/:id/questions', async (req, res) => {
  const db = await getDb();
  const test = await db.get('SELECT * FROM tests WHERE id = ?', req.params.id);
  if (!test) return res.render('error', { message: 'Test not found.' });
  const questions = await db.all('SELECT * FROM questions WHERE test_id = ? ORDER BY order_num', req.params.id);
  const formatted = questions.map(q => ({ ...q, options: q.options ? JSON.parse(q.options) : [] }));
  res.render('admin/questions', { user: req.user, test, questions: formatted, error: null });
});

router.post('/test/:id/questions', async (req, res) => {
  const { question_text, question_type, correct_answer, marks, options_raw } = req.body;
  const db = await getDb();
  const test = await db.get('SELECT * FROM tests WHERE id = ?', req.params.id);
  let options = null;
  if (question_type === 'mcq') {
    const opts = (options_raw || '').split('\n').map(o => o.trim()).filter(Boolean);
    if (opts.length < 2) {
      const questions = await db.all('SELECT * FROM questions WHERE test_id = ? ORDER BY order_num', req.params.id);
      const formatted = questions.map(q => ({ ...q, options: q.options ? JSON.parse(q.options) : [] }));
      return res.render('admin/questions', { user: req.user, test, questions: formatted, error: 'MCQ needs at least 2 options.' });
    }
    options = JSON.stringify(opts);
  }
  const row = await db.get('SELECT MAX(order_num) as m FROM questions WHERE test_id = ?', req.params.id);
  const maxOrder = row.m || 0;
  await db.run(
    'INSERT INTO questions (test_id, question_text, question_type, options, correct_answer, marks, order_num) VALUES (?, ?, ?, ?, ?, ?, ?)',
    req.params.id, question_text, question_type, options, correct_answer, parseInt(marks) || 1, maxOrder + 1
  );
  res.redirect(`/admin/test/${req.params.id}/questions`);
});

router.post('/question/:id/delete', async (req, res) => {
  const db = await getDb();
  const q = await db.get('SELECT test_id FROM questions WHERE id = ?', req.params.id);
  await db.run('DELETE FROM questions WHERE id = ?', req.params.id);
  res.redirect(`/admin/test/${q?.test_id}/questions`);
});

router.get('/test/:id/results', async (req, res) => {
  const db = await getDb();
  const test = await db.get('SELECT * FROM tests WHERE id = ?', req.params.id);
  if (!test) return res.render('error', { message: 'Test not found.' });
  const results = await db.all(`
    SELECT a.*, u.name, u.email FROM attempts a JOIN users u ON a.user_id = u.id
    WHERE a.test_id = ? AND a.status = 'completed' ORDER BY a.submitted_at DESC
  `, req.params.id);
  res.render('admin/results', { user: req.user, test, results });
});

module.exports = router;
