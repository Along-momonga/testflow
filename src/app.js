const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const { connectDb, User, Test, Question } = require('./models/db');
const bcrypt = require('bcryptjs');

const authRoutes    = require('./routes/auth');
const studentRoutes = require('./routes/student');
const adminRoutes   = require('./routes/admin');

const app = express();
const PORT = process.env.PORT || 3000;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, '../public')));

app.use('/', authRoutes);
app.use('/', studentRoutes);
app.use('/admin', adminRoutes);
app.get('/', (req, res) => res.redirect('/login'));
app.use((req, res) => res.status(404).render('error', { message: 'Page not found.' }));

const seedTests = [
  {
    title: 'Node.js Fundamentals',
    description: 'Core Node.js concepts, modules, async behavior, and server basics for new learners.',
    duration_minutes: 25,
    pass_score: 60,
    questions: [
      {
        question_text: 'What is Node.js primarily used for?',
        question_type: 'short',
        correct_answer: 'Server-side JavaScript runtime',
        marks: 5,
      },
      {
        question_text: 'Which module is built into Node.js for working with files?',
        question_type: 'mcq',
        options: ['fs', 'http', 'path', 'url'],
        correct_answer: 'fs',
        marks: 5,
      },
      {
        question_text: 'What does the Node.js event loop help manage?',
        question_type: 'short',
        correct_answer: 'Asynchronous operations',
        marks: 5,
      },
      {
        question_text: 'Which command starts a Node.js project dependency installation?',
        question_type: 'mcq',
        options: ['npm install', 'node init', 'npm build', 'node install'],
        correct_answer: 'npm install',
        marks: 5,
      },
    ],
  },
  {
    title: 'MongoDB Basics',
    description: 'Collections, documents, queries, and common MongoDB usage patterns for beginners.',
    duration_minutes: 25,
    pass_score: 60,
    questions: [
      {
        question_text: 'What type of data does MongoDB store?',
        question_type: 'short',
        correct_answer: 'Documents',
        marks: 5,
      },
      {
        question_text: 'Which MongoDB shell command lists databases?',
        question_type: 'mcq',
        options: ['show dbs', 'show collections', 'use db', 'db.stats()'],
        correct_answer: 'show dbs',
        marks: 5,
      },
      {
        question_text: 'What is a MongoDB collection closest to in relational databases?',
        question_type: 'short',
        correct_answer: 'Table',
        marks: 5,
      },
      {
        question_text: 'Which operator is commonly used to match exact values in a MongoDB query?',
        question_type: 'mcq',
        options: ['$eq', '$sum', '$push', '$sort'],
        correct_answer: '$eq',
        marks: 5,
      },
    ],
  },
];

async function seedDefaultTests(admin) {
  for (const sampleTest of seedTests) {
    let test = await Test.findOne({ title: sampleTest.title });

    if (!test) {
      test = await Test.create({
        title: sampleTest.title,
        description: sampleTest.description,
        duration_minutes: sampleTest.duration_minutes,
        pass_score: sampleTest.pass_score,
        is_active: true,
        created_by: admin._id,
      });
    }

    const questionCount = await Question.countDocuments({ test_id: test._id });
    if (questionCount === 0) {
      for (let index = 0; index < sampleTest.questions.length; index += 1) {
        const question = sampleTest.questions[index];
        await Question.create({
          test_id: test._id,
          question_text: question.question_text,
          question_type: question.question_type,
          options: question.options || [],
          correct_answer: question.correct_answer,
          marks: question.marks,
          order_num: index + 1,
        });
      }
    }
  }
}

async function start() {
  await connectDb();

  // Seed default admin
  const admin = await User.findOne({ email: 'admin@test.com' });
  if (!admin) {
    const hashed = bcrypt.hashSync('admin123', 10);
    await User.create({ name: 'Admin', email: 'admin@test.com', password: hashed, role: 'admin' });
    console.log('✅ Default admin created: admin@test.com / admin123');
  }

  const seededAdmin = await User.findOne({ email: 'admin@test.com' });
  await seedDefaultTests(seededAdmin);

  app.listen(PORT, () => console.log(`🚀 Server running at http://localhost:${PORT}`));
}

start().catch(console.error);
