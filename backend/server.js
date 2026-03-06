// server.js - HelpDesk Pro Express Server
require('dotenv').config();

const express = require('express');
const cors    = require('cors');
const path    = require('path');
const bcrypt  = require('bcryptjs');
const multer  = require('multer');

const { pool, testConnection } = require('./db');

const app  = express();
const PORT = process.env.PORT || 5000;

// Multer for file uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }
});

// Middleware
app.use(cors({
  origin: '*',
  methods: ['GET','POST','PUT','DELETE','OPTIONS'],
  allowedHeaders: ['Content-Type','Authorization']
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Attachment upload route
app.post('/api/tickets/:id/attachments', upload.array('files', 10), (req, res) => {
  res.json({ message: 'Files uploaded', files: req.files });
});

// Serve frontend
app.use(express.static(path.join(__dirname, '../frontend/public')));

// API Routes
app.use('/api/auth',          require('./routes/auth'));
app.use('/api/users',         require('./routes/users'));
app.use('/api/tickets',       require('./routes/tickets'));
app.use('/api/conversations', require('./routes/conversations'));
app.use('/api/activity',      require('./routes/activity'));

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/public/index.html'));
});

// Ensure admin user
async function ensureAdmin() {
  try {
    const email    = (process.env.ADMIN_EMAIL || 'itadmin@ktmj.org').toLowerCase().trim();
    const password = (process.env.ADMIN_PASSWORD || 'Admin@1234').trim();
    const hash     = await bcrypt.hash(password, 10);

    const [rows] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);

    if (rows.length === 0) {
      await pool.query(
        'INSERT INTO users (name, email, password, role, status, department) VALUES (?, ?, ?, ?, ?, ?)',
        ['IT Admin', email, hash, 'Admin', 'Active', 'IT Support']
      );
      console.log('[Admin] Created:', email);
    } else {
      await pool.query(
        'UPDATE users SET password = ?, role="Admin", status="Active" WHERE email = ?',
        [hash, email]
      );
      console.log('[Admin] Password refreshed for:', email);
    }

  } catch (err) {
    console.error('[Admin] Error:', err.message);
  }
}

// Start server
async function start() {
  await testConnection();
  await ensureAdmin();

  app.listen(PORT, () => {
    console.log('HelpDesk Pro running at http://localhost:' + PORT);
  });
}

start();