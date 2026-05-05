const mongoose = require('mongoose');

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/testflow';

async function connectDb() {
  await mongoose.connect(MONGO_URI);
  console.log('✅ MongoDB connected:', MONGO_URI);
}

// ─── USER SCHEMA ───────────────────────────────────────────
const userSchema = new mongoose.Schema({
  name:      { type: String, required: true },
  email:     { type: String, required: true, unique: true },
  password:  { type: String, required: true },
  role:      { type: String, enum: ['student', 'admin'], default: 'student' },
}, { timestamps: true });

// ─── TEST SCHEMA ───────────────────────────────────────────
const testSchema = new mongoose.Schema({
  title:            { type: String, required: true },
  description:      { type: String, default: '' },
  duration_minutes: { type: Number, required: true, default: 30 },
  pass_score:       { type: Number, required: true, default: 60 },
  is_active:        { type: Boolean, default: true },
  created_by:       { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

// ─── QUESTION SCHEMA ───────────────────────────────────────
const questionSchema = new mongoose.Schema({
  test_id:        { type: mongoose.Schema.Types.ObjectId, ref: 'Test', required: true },
  question_text:  { type: String, required: true },
  question_type:  { type: String, enum: ['mcq', 'short'], required: true },
  options:        { type: [String], default: [] },
  correct_answer: { type: String, required: true },
  marks:          { type: Number, default: 1 },
  order_num:      { type: Number, default: 0 },
});

// ─── ATTEMPT SCHEMA ────────────────────────────────────────
const attemptSchema = new mongoose.Schema({
  user_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  test_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'Test', required: true },
  started_at:   { type: Date, default: Date.now },
  submitted_at: { type: Date },
  score:        { type: Number },
  total_marks:  { type: Number },
  percentage:   { type: Number },
  passed:       { type: Boolean },
  status:       { type: String, enum: ['in_progress', 'completed'], default: 'in_progress' },
});

// ─── ANSWER SCHEMA ─────────────────────────────────────────
const answerSchema = new mongoose.Schema({
  attempt_id:    { type: mongoose.Schema.Types.ObjectId, ref: 'Attempt', required: true },
  question_id:   { type: mongoose.Schema.Types.ObjectId, ref: 'Question', required: true },
  given_answer:  { type: String, default: '' },
  is_correct:    { type: Boolean, default: false },
  marks_awarded: { type: Number, default: 0 },
});

const User     = mongoose.model('User',     userSchema);
const Test     = mongoose.model('Test',     testSchema);
const Question = mongoose.model('Question', questionSchema);
const Attempt  = mongoose.model('Attempt',  attemptSchema);
const Answer   = mongoose.model('Answer',   answerSchema);

module.exports = { connectDb, User, Test, Question, Attempt, Answer };
