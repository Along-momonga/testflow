const express = require('express');
const { getDb } = require('../models/db');
const { authenticate } = require('../middleware/auth');
const router = express.Router();

router.get('/dashboard', authenticate, async (req, res) => {
  const db = await getDb();
  const tests = await db.all('SELECT * FROM tests WHERE is_active = 1 ORDER BY created_at DESC');
  const attempts = await db.all(
    'SELECT a.*, t.title FROM attempts a JOIN tests t ON a.test_id = t.id WHERE a.user_id = ? ORDER BY a.started_at DESC',
    req.user.id
  );
  res.render('student/dashboard', { user: req.user, tests, attempts });
});

router.post('/test/:id/start', authenticate, async (req, res) => {
  const db = await getDb();
  const test = await db.get('SELECT * FROM tests WHERE id = ? AND is_active = 1', req.params.id);
  if (!test) return res.render('error', { message: 'Test not found.' });
  const existing = await db.get(
    "SELECT * FROM attempts WHERE user_id = ? AND test_id = ? AND status = 'in_progress'",
    req.user.id, test.id
  );
  let attemptId;
  if (existing) {
    attemptId = existing.id;
  } else {
    const result = await db.run(
      "INSERT INTO attempts (user_id, test_id, status) VALUES (?, ?, 'in_progress')",
      req.user.id, test.id
    );
    attemptId = result.lastID;
  }
  res.redirect(`/test/${test.id}/attempt/${attemptId}`);
});

router.get('/test/:id/attempt/:attemptId', authenticate, async (req, res) => {
  const db = await getDb();
  const attempt = await db.get(
    "SELECT * FROM attempts WHERE id = ? AND user_id = ? AND status = 'in_progress'",
    req.params.attemptId, req.user.id
  );
  if (!attempt) return res.redirect('/dashboard');
  const test = await db.get('SELECT * FROM tests WHERE id = ?', req.params.id);
  const questions = await db.all('SELECT * FROM questions WHERE test_id = ? ORDER BY order_num', req.params.id);
  const startedAt = new Date(attempt.started_at.replace(" ", "T") + "Z").getTime();
  const elapsed = Math.floor((Date.now() - startedAt) / 1000);
  const remaining = Math.max(0, test.duration_minutes * 60 - elapsed);
  if (remaining === 0) return res.redirect(`/test/${req.params.id}/attempt/${req.params.attemptId}/submit`);
  const questionsFormatted = questions.map(q => ({ ...q, options: q.options ? JSON.parse(q.options) : null }));
  res.render('student/test', { test, questions: questionsFormatted, attempt, remaining, user: req.user });
});

router.post('/test/:id/attempt/:attemptId/submit', authenticate, async (req, res) => {
  const db = await getDb();
  const attempt = await db.get(
    "SELECT * FROM attempts WHERE id = ? AND user_id = ? AND status = 'in_progress'",
    req.params.attemptId, req.user.id
  );
  if (!attempt) return res.redirect('/dashboard');
  const test = await db.get('SELECT * FROM tests WHERE id = ?', req.params.id);
  const questions = await db.all('SELECT * FROM questions WHERE test_id = ?', req.params.id);
  let totalMarks = 0, earnedScore = 0;
  for (const q of questions) {
    totalMarks += q.marks;
    const given = req.body[`q_${q.id}`] || '';
    const isCorrect = given.trim().toLowerCase() === q.correct_answer.trim().toLowerCase() ? 1 : 0;
    const marksAwarded = isCorrect ? q.marks : 0;
    earnedScore += marksAwarded;
    await db.run(
      'INSERT INTO answers (attempt_id, question_id, given_answer, is_correct, marks_awarded) VALUES (?, ?, ?, ?, ?)',
      attempt.id, q.id, given, isCorrect, marksAwarded
    );
  }
  const percentage = totalMarks > 0 ? Math.round((earnedScore / totalMarks) * 100) : 0;
  const passed = percentage >= test.pass_score ? 1 : 0;
  await db.run(
    "UPDATE attempts SET submitted_at = CURRENT_TIMESTAMP, score = ?, total_marks = ?, percentage = ?, passed = ?, status = 'completed' WHERE id = ?",
    earnedScore, totalMarks, percentage, passed, attempt.id
  );
  res.redirect(`/result/${attempt.id}`);
});

router.get('/test/:id/attempt/:attemptId/submit', authenticate, async (req, res) => {
  const db = await getDb();
  const attempt = await db.get("SELECT * FROM attempts WHERE id = ? AND user_id = ?", req.params.attemptId, req.user.id);
  if (!attempt || attempt.status === 'completed') return res.redirect(`/result/${req.params.attemptId}`);
  const questions = await db.all('SELECT * FROM questions WHERE test_id = ?', req.params.id);
  const totalMarks = questions.reduce((s, q) => s + q.marks, 0);
  await db.run(
    "UPDATE attempts SET submitted_at = CURRENT_TIMESTAMP, score = 0, total_marks = ?, percentage = 0, passed = 0, status = 'completed' WHERE id = ?",
    totalMarks, attempt.id
  );
  res.redirect(`/result/${req.params.attemptId}`);
});

router.get('/result/:attemptId', authenticate, async (req, res) => {
  const db = await getDb();
  const attempt = await db.get(
    'SELECT a.*, t.title, t.pass_score, t.duration_minutes FROM attempts a JOIN tests t ON a.test_id = t.id WHERE a.id = ? AND a.user_id = ?',
    req.params.attemptId, req.user.id
  );
  if (!attempt) return res.redirect('/dashboard');
  const answers = await db.all(`
    SELECT ans.*, q.question_text, q.question_type, q.correct_answer, q.marks, q.options
    FROM answers ans JOIN questions q ON ans.question_id = q.id
    WHERE ans.attempt_id = ? ORDER BY q.order_num
  `, req.params.attemptId);
  const formatted = answers.map(a => ({ ...a, options: a.options ? JSON.parse(a.options) : null }));
  res.render('student/result', { attempt, answers: formatted, user: req.user });
});

module.exports = router;
