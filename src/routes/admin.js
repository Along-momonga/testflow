const express = require('express');
const { Test, Question, Attempt, Answer, User } = require('../models/db');
const { authenticate, requireAdmin } = require('../middleware/auth');
const router = express.Router();

function toIdArray(testIds) {
  if (!testIds) return [];
  return Array.isArray(testIds) ? testIds : [testIds];
}

router.use(authenticate, requireAdmin);

// Admin dashboard
router.get('/', async (req, res) => {
  const tests = await Test.find().populate('created_by', 'name').sort({ createdAt: -1 });
  const testsWithStats = await Promise.all(tests.map(async (t) => {
    const question_count = await Question.countDocuments({ test_id: t._id });
    const attempt_count  = await Attempt.countDocuments({ test_id: t._id, status: 'completed' });
    
    // Calculate pass rate
    const completedAttempts = await Attempt.find({ test_id: t._id, status: 'completed' });
    const passedCount = completedAttempts.filter(a => a.passed).length;
    const passRate = attempt_count > 0 ? Math.round((passedCount / attempt_count) * 100) : 0;
    
    // Calculate score distribution
    const distribution = { '90-100': 0, '70-89': 0, '50-69': 0, 'below50': 0 };
    completedAttempts.forEach(a => {
      if (a.percentage >= 90) distribution['90-100']++;
      else if (a.percentage >= 70) distribution['70-89']++;
      else if (a.percentage >= 50) distribution['50-69']++;
      else distribution['below50']++;
    });
    
    return { ...t.toObject(), question_count, attempt_count, passRate, distribution };
  }));
  
  const userCount = await User.countDocuments({ role: 'student' });
  const recentResults = await Attempt.find({ status: 'completed' })
    .populate('user_id', 'name email')
    .populate('test_id', 'title')
    .sort({ submitted_at: -1 })
    .limit(8);
  
  // Calculate activity feed (tests, users, attempts from last 24 hours)
  const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recentTests = await Test.find({ createdAt: { $gte: twentyFourHoursAgo } }).sort({ createdAt: -1 }).limit(5);
  const recentUsers = await User.find({ createdAt: { $gte: twentyFourHoursAgo }, role: 'student' }).sort({ createdAt: -1 }).limit(5);
  const recentAttempts = await Attempt.find({ submitted_at: { $gte: twentyFourHoursAgo } })
    .populate('user_id', 'name')
    .populate('test_id', 'title')
    .sort({ submitted_at: -1 })
    .limit(5);
  
  // Combine activities
  const activities = [];
  recentAttempts.forEach(a => {
    activities.push({
      type: 'attempt',
      timestamp: a.submitted_at,
      student: a.user_id?.name,
      test: a.test_id?.title,
      score: a.score,
      total: a.total_marks,
      passed: a.passed
    });
  });
  recentTests.forEach(t => {
    activities.push({
      type: 'test',
      timestamp: t.createdAt,
      title: t.title
    });
  });
  recentUsers.forEach(u => {
    activities.push({
      type: 'user',
      timestamp: u.createdAt,
      name: u.name
    });
  });
  activities.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  res.render('admin/dashboard', { 
    user: req.user, 
    tests: testsWithStats, 
    userCount, 
    recentResults,
    activities: activities.slice(0, 6),
    activeTab: req.query.tab || 'overview'
  });
});

// New test form
router.get('/test/new', (req, res) =>
  res.render('admin/test-form', { user: req.user, test: null, error: null }));

// Create test
router.post('/test/new', async (req, res) => {
  const { title, description, duration_minutes, pass_score } = req.body;
  if (!title || !duration_minutes)
    return res.render('admin/test-form', { user: req.user, test: null, error: 'Title and duration are required.' });
  const test = await Test.create({
    title, description,
    duration_minutes: parseInt(duration_minutes),
    pass_score: parseInt(pass_score) || 60,
    created_by: req.user.id
  });
  res.redirect(`/admin/test/${test._id}/questions`);
});

// Edit test form
router.get('/test/:id/edit', async (req, res) => {
  const test = await Test.findById(req.params.id);
  if (!test) return res.render('error', { message: 'Test not found.' });
  res.render('admin/test-form', { user: req.user, test, error: null });
});

// Update test
router.post('/test/:id/edit', async (req, res) => {
  const { title, description, duration_minutes, pass_score, is_active } = req.body;
  await Test.findByIdAndUpdate(req.params.id, {
    title, description,
    duration_minutes: parseInt(duration_minutes),
    pass_score: parseInt(pass_score),
    is_active: is_active ? true : false
  });
  res.redirect('/admin');
});

// Delete test
router.post('/test/:id/delete', async (req, res) => {
  await Test.findByIdAndDelete(req.params.id);
  await Question.deleteMany({ test_id: req.params.id });
  res.redirect('/admin');
});

// Questions page
router.get('/test/:id/questions', async (req, res) => {
  const test = await Test.findById(req.params.id);
  if (!test) return res.render('error', { message: 'Test not found.' });
  const questions = await Question.find({ test_id: req.params.id }).sort({ order_num: 1 });
  res.render('admin/questions', { user: req.user, test, questions, error: null });
});

// Add question
router.post('/test/:id/questions', async (req, res) => {
  const { question_text, question_type, correct_answer, marks, options_raw } = req.body;
  const test = await Test.findById(req.params.id);

  let options = [];
  if (question_type === 'mcq') {
    options = (options_raw || '').split('\n').map(o => o.trim()).filter(Boolean);
    if (options.length < 2) {
      const questions = await Question.find({ test_id: req.params.id }).sort({ order_num: 1 });
      return res.render('admin/questions', { user: req.user, test, questions, error: 'MCQ needs at least 2 options.' });
    }
  }

  const lastQ = await Question.findOne({ test_id: req.params.id }).sort({ order_num: -1 });
  const order_num = lastQ ? lastQ.order_num + 1 : 1;

  await Question.create({
    test_id: req.params.id, question_text, question_type,
    options, correct_answer, marks: parseInt(marks) || 1, order_num
  });
  res.redirect(`/admin/test/${req.params.id}/questions`);
});

// Delete question
router.post('/question/:id/delete', async (req, res) => {
  const q = await Question.findByIdAndDelete(req.params.id);
  res.redirect(`/admin/test/${q?.test_id}/questions`);
});

// View results
router.get('/test/:id/results', async (req, res) => {
  const test = await Test.findById(req.params.id);
  if (!test) return res.render('error', { message: 'Test not found.' });
  const results = await Attempt.find({ test_id: req.params.id, status: 'completed' })
    .populate('user_id', 'name email')
    .sort({ submitted_at: -1 });
  res.render('admin/results', { user: req.user, test, results });
});

// View a single student result from admin dashboard
router.get('/attempt/:attemptId/result', async (req, res) => {
  const attempt = await Attempt.findOne({ _id: req.params.attemptId, status: 'completed' })
    .populate('test_id')
    .populate('user_id', 'name email');

  if (!attempt) return res.render('error', { message: 'Result not found.' });

  const answers = await Answer.find({ attempt_id: attempt._id })
    .populate('question_id');

  res.render('admin/result', { user: req.user, attempt, answers });
});

// Bulk delete tests
router.post('/bulk/delete', async (req, res) => {
  const ids = toIdArray(req.body.testIds);
  if (ids.length === 0) return res.redirect('/admin?tab=tests');
  
  for (const id of ids) {
    await Test.findByIdAndDelete(id);
    await Question.deleteMany({ test_id: id });
  }
  res.redirect('/admin?tab=tests');
});

// Bulk deactivate tests
router.post('/bulk/deactivate', async (req, res) => {
  const ids = toIdArray(req.body.testIds);
  if (ids.length === 0) return res.redirect('/admin?tab=tests');
  
  for (const id of ids) {
    await Test.findByIdAndUpdate(id, { is_active: false });
  }
  res.redirect('/admin?tab=tests');
});

// Bulk activate tests
router.post('/bulk/activate', async (req, res) => {
  const ids = toIdArray(req.body.testIds);
  if (ids.length === 0) return res.redirect('/admin?tab=tests');
  
  for (const id of ids) {
    await Test.findByIdAndUpdate(id, { is_active: true });
  }
  res.redirect('/admin?tab=tests');
});

// Export results as CSV
router.get('/export/results', async (req, res) => {
  const attempts = await Attempt.find({ status: 'completed' })
    .populate('user_id', 'name email')
    .populate('test_id', 'title');
  
  let csv = 'Student Name,Email,Test Title,Score,Total Marks,Percentage,Status\n';
  attempts.forEach(a => {
    csv += `"${a.user_id?.name || ''}","${a.user_id?.email || ''}","${a.test_id?.title || ''}",${a.score},${a.total_marks},${a.percentage},"${a.passed ? 'Passed' : 'Failed'}"\n`;
  });
  
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="test-results.csv"');
  res.send(csv);
});

module.exports = router;
