const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const { getDb } = require('./models/db');
const bcrypt = require('bcryptjs');

const authRoutes = require('./routes/auth');
const studentRoutes = require('./routes/student');
const adminRoutes = require('./routes/admin');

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

async function start() {
  const db = await getDb();
  const admin = await db.get("SELECT id FROM users WHERE email = 'admin@test.com'");
  if (!admin) {
    const hashed = bcrypt.hashSync('admin123', 10);
    await db.run("INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, 'admin')", 'Admin', 'admin@test.com', hashed);
    console.log('✅ Default admin created: admin@test.com / admin123');
  }
  app.listen(PORT, () => console.log(`🚀 Server running at http://localhost:${PORT}`));
}

start().catch(console.error);
