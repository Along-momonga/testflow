const express = require('express');
const { Test, Question, Attempt, Answer } = require('../models/db');
const { authenticate } = require('../middleware/auth');
const PDFDocument = require('pdfkit');
const router = express.Router();

// Dashboard
router.get('/dashboard', authenticate, async (req, res) => {
  const tests = await Test.find({ is_active: true }).sort({ createdAt: -1 });
  const attempts = await Attempt.find({ user_id: req.user.id })
    .populate('test_id', 'title pass_score duration_minutes')
    .sort({ started_at: -1 });

  const completedAttempts = attempts.filter(a => a.status === 'completed' && a.test_id);
  const completedSorted = [...completedAttempts].sort(
    (a, b) => new Date(b.submitted_at || 0) - new Date(a.submitted_at || 0)
  );

  const latestAttemptByTest = new Map();
  completedSorted.forEach((attempt) => {
    const key = String(attempt.test_id._id);
    if (!latestAttemptByTest.has(key)) latestAttemptByTest.set(key, attempt);
  });

  const testsWithMeta = tests.map((test) => {
    const passScore = test.pass_score || 60;
    const latest = latestAttemptByTest.get(String(test._id));
    let difficulty = 'Medium';
    if (passScore <= 55) difficulty = 'Easy';
    if (passScore >= 75) difficulty = 'Hard';

    return {
      ...test.toObject(),
      latestAttempt: latest || null,
      difficulty,
    };
  });

  const testsCompleted = completedAttempts.length;
  const passedCount = completedAttempts.filter(a => a.passed).length;
  const passRate = testsCompleted > 0 ? Math.round((passedCount / testsCompleted) * 100) : 0;
  const bestAttempt = completedAttempts.reduce((best, cur) => {
    if (!best) return cur;
    return (cur.percentage || 0) > (best.percentage || 0) ? cur : best;
  }, null);

  const achievements = {
    firstAttempt: attempts.length > 0,
    firstPass: passedCount > 0,
    speedRunner: completedAttempts.some((a) => {
      if (!a.started_at || !a.submitted_at || !a.test_id?.duration_minutes) return false;
      const elapsedSec = Math.floor((new Date(a.submitted_at) - new Date(a.started_at)) / 1000);
      return elapsedSec > 0 && elapsedSec <= a.test_id.duration_minutes * 60 * 0.5;
    }),
    perfectScore: completedAttempts.some(a => (a.percentage || 0) === 100),
  };

  res.render('student/dashboard', {
    user: req.user,
    tests: testsWithMeta,
    attempts: completedSorted,
    summary: {
      testsCompleted,
      availableTests: testsWithMeta.length,
      passRate,
      passedCount,
      bestAttempt,
    },
    achievements,
  });
});

// Start test
router.post('/test/:id/start', authenticate, async (req, res) => {
  const test = await Test.findById(req.params.id);
  if (!test) return res.render('error', { message: 'Test not found.' });

  let attempt = await Attempt.findOne({
    user_id: req.user.id, test_id: test._id, status: 'in_progress'
  });
  if (!attempt) {
    attempt = await Attempt.create({ user_id: req.user.id, test_id: test._id });
  }
  res.redirect(`/test/${test._id}/attempt/${attempt._id}`);
});

// Take test
router.get('/test/:id/attempt/:attemptId', authenticate, async (req, res) => {
  const attempt = await Attempt.findOne({
    _id: req.params.attemptId, user_id: req.user.id, status: 'in_progress'
  });
  if (!attempt) return res.redirect('/dashboard');

  const test = await Test.findById(req.params.id);
  const questions = await Question.find({ test_id: req.params.id }).sort({ order_num: 1 });

  const elapsed = Math.floor((Date.now() - new Date(attempt.started_at).getTime()) / 1000);
  const remaining = Math.max(0, test.duration_minutes * 60 - elapsed);
  if (remaining === 0) return res.redirect(`/test/${req.params.id}/attempt/${req.params.attemptId}/submit`);

  res.render('student/test', { test, questions, attempt, remaining, user: req.user });
});

// Submit test
router.post('/test/:id/attempt/:attemptId/submit', authenticate, async (req, res) => {
  const attempt = await Attempt.findOne({
    _id: req.params.attemptId, user_id: req.user.id, status: 'in_progress'
  });
  if (!attempt) return res.redirect('/dashboard');

  const test      = await Test.findById(req.params.id);
  const questions = await Question.find({ test_id: req.params.id });

  let totalMarks = 0, earnedScore = 0;
  for (const q of questions) {
    totalMarks += q.marks;
    const given    = req.body[`q_${q._id}`] || '';
    const isCorrect = given.trim().toLowerCase() === q.correct_answer.trim().toLowerCase();
    const marksAwarded = isCorrect ? q.marks : 0;
    earnedScore += marksAwarded;
    await Answer.create({
      attempt_id: attempt._id, question_id: q._id,
      given_answer: given, is_correct: isCorrect, marks_awarded: marksAwarded
    });
  }

  const percentage = totalMarks > 0 ? Math.round((earnedScore / totalMarks) * 100) : 0;
  const passed = percentage >= test.pass_score;
  await Attempt.findByIdAndUpdate(attempt._id, {
    submitted_at: new Date(), score: earnedScore,
    total_marks: totalMarks, percentage, passed, status: 'completed'
  });

  res.redirect(`/result/${attempt._id}`);
});

// Auto-submit on timeout
router.get('/test/:id/attempt/:attemptId/submit', authenticate, async (req, res) => {
  const attempt = await Attempt.findOne({ _id: req.params.attemptId, user_id: req.user.id });
  if (!attempt || attempt.status === 'completed') return res.redirect(`/result/${req.params.attemptId}`);
  const questions = await Question.find({ test_id: req.params.id });
  const totalMarks = questions.reduce((s, q) => s + q.marks, 0);
  await Attempt.findByIdAndUpdate(attempt._id, {
    submitted_at: new Date(), score: 0,
    total_marks: totalMarks, percentage: 0, passed: false, status: 'completed'
  });
  res.redirect(`/result/${req.params.attemptId}`);
});

// Result page
router.get('/result/:attemptId', authenticate, async (req, res) => {
  const attempt = await Attempt.findOne({ _id: req.params.attemptId, user_id: req.user.id })
    .populate('test_id');
  if (!attempt) return res.redirect('/dashboard');

  const answers = await Answer.find({ attempt_id: attempt._id })
    .populate('question_id');

  res.render('student/result', { attempt, answers, user: req.user });
});

// Download result as PDF
router.get('/result/:attemptId/pdf', authenticate, async (req, res) => {
  const attempt = await Attempt.findOne({ _id: req.params.attemptId, user_id: req.user.id, status: 'completed' })
    .populate('test_id', 'title pass_score')
    .populate('user_id', 'name email');
  if (!attempt) return res.redirect('/dashboard');

  const answers = await Answer.find({ attempt_id: attempt._id }).populate('question_id');

  const safeTitle = (attempt.test_id?.title || 'result').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase();
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}-result.pdf"`);

  const doc = new PDFDocument({ margin: 48, size: 'A4' });
  doc.pipe(res);

  doc.fontSize(20).text('TestFlow - Result Report', { align: 'left' });
  doc.moveDown(0.5);
  doc.fontSize(12).text(`Student: ${attempt.user_id?.name || 'Student'}`);
  doc.text(`Email: ${attempt.user_id?.email || '-'}`);
  doc.text(`Test: ${attempt.test_id?.title || '-'}`);
  doc.text(`Submitted: ${attempt.submitted_at ? new Date(attempt.submitted_at).toLocaleString() : '-'}`);
  doc.moveDown(0.4);
  doc.text(`Score: ${attempt.score}/${attempt.total_marks} (${attempt.percentage}%)`);
  doc.text(`Status: ${attempt.passed ? 'Passed' : 'Failed'}`);
  doc.moveDown(1);

  doc.fontSize(14).text('Answer Review');
  doc.moveDown(0.4);
  doc.fontSize(10);

  answers.forEach((answer, index) => {
    if (doc.y > 730) doc.addPage();
    const question = answer.question_id;
    doc.text(`${index + 1}. ${question?.question_text || 'Question'}`, { continued: false });
    doc.fillColor('#555555').text(`Your answer: ${answer.given_answer || '(no answer)'}`);
    doc.fillColor('#15803d').text(`Correct answer: ${question?.correct_answer || '-'}`);
    doc.fillColor(answer.is_correct ? '#15803d' : '#b91c1c').text(`Result: ${answer.is_correct ? 'Correct' : 'Wrong'} | Marks: ${answer.marks_awarded}/${question?.marks || 0}`);
    doc.fillColor('#111111').moveDown(0.7);
  });

  doc.end();
});

module.exports = router;
