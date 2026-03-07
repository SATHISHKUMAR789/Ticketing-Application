// server.js - HelpDesk Pro Express Server
require('dotenv').config();
const express  = require('express');
const cors     = require('cors');
const path     = require('path');
const bcrypt   = require('bcryptjs');
const multer   = require('multer');
const { pool, testConnection } = require('./db');

const app  = express();
const PORT = process.env.PORT || 5000;

// ── Middleware ──────────────────────────────────────────────
app.use(cors({ origin: '*', methods: ['GET','POST','PUT','DELETE','OPTIONS'], allowedHeaders: ['Content-Type','Authorization'] }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Multer for file uploads (applied only to attachment routes)
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
app.use('/api/tickets/:id/attachments', upload.array('files', 10));

// ── Static Frontend ─────────────────────────────────────────
app.use(express.static(path.join(__dirname, '../frontend/public')));

// ── API Routes ──────────────────────────────────────────────
app.use('/api/auth',          require('./routes/auth'));
app.use('/api/users',         require('./routes/users'));
app.use('/api/tickets',       require('./routes/tickets'));
app.use('/api/conversations', require('./routes/conversations'));
app.use('/api/activity',      require('./routes/activity'));
app.use('/api/notifications', require('./routes/notifications').router);

// ── Health Check ────────────────────────────────────────────
app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

// ── SPA Fallback ────────────────────────────────────────────
app.get('*', (req, res) => res.sendFile(path.join(__dirname, '../frontend/public/index.html')));

// ── Auto-migrate: safely add all missing columns/tables ─────
async function runMigrations() {
  // Helper: add column only if missing (works on MySQL 5.7+ and 8+)
  async function addCol(table, col, definition) {
    try {
      await pool.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${col} ${definition}`);
    } catch (e1) {
      // MySQL 5.7 doesn't support IF NOT EXISTS on ALTER — check manually
      try {
        const [cols] = await pool.query(
          `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
           WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
          [table, col]
        );
        if (cols.length === 0) {
          await pool.query(`ALTER TABLE ${table} ADD COLUMN ${col} ${definition}`);
          console.log('[Migration] Added column:', table + '.' + col);
        }
      } catch (e2) {
        console.warn('[Migration] Could not add ' + table + '.' + col + ':', e2.message);
      }
    }
  }

  try {
    // tickets table — new columns
    await addCol('tickets', 'department',   'VARCHAR(100) AFTER category');
    await addCol('tickets', 'forwarded_at', 'TIMESTAMP NULL AFTER ticket_date');
    await addCol('tickets', 'completed_at', 'TIMESTAMP NULL AFTER forwarded_at');

    // notifications table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS notifications (
        id         INT AUTO_INCREMENT PRIMARY KEY,
        user_id    INT NOT NULL,
        type       VARCHAR(50) NOT NULL DEFAULT 'info',
        title      VARCHAR(200) NOT NULL,
        body       TEXT,
        ticket_id  VARCHAR(20),
        is_read    TINYINT(1) DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    // attachments table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS attachments (
        id          INT AUTO_INCREMENT PRIMARY KEY,
        ticket_id   VARCHAR(20) NOT NULL,
        filename    VARCHAR(255) NOT NULL,
        size        INT DEFAULT 0,
        uploader_id INT,
        uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (ticket_id)   REFERENCES tickets(id) ON DELETE CASCADE,
        FOREIGN KEY (uploader_id) REFERENCES users(id)   ON DELETE SET NULL
      )
    `);

    console.log('[Migration] ✓ Schema up to date');
  } catch (err) {
    console.warn('[Migration] Warning:', err.message);
  }
}

// ── Ensure Admin user exists with correct password ──────────
async function ensureAdmin() {
  try {
    const email    = (process.env.ADMIN_EMAIL    || 'itadmin@ktmj.org').toLowerCase().trim();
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
        'UPDATE users SET password = ?, role = "Admin", status = "Active" WHERE email = ?',
        [hash, email]
      );
      console.log('[Admin] Password synced for:', email);
    }
  } catch (err) {
    console.error('[Admin] Error:', err.message);
  }
}

// ── Auto-pending: tickets not resolved within 12h → pending ─
async function runAutoPending() {
  try {
    const [result] = await pool.query(`
      UPDATE tickets
      SET status = 'pending'
      WHERE status = 'open'
        AND forwarded_at IS NOT NULL
        AND TIMESTAMPDIFF(HOUR, forwarded_at, NOW()) >= 12
        AND completed_at IS NULL
    `);
    if (result.affectedRows > 0) {
      await pool.query(
        'INSERT INTO activity_log (dot_color, message) VALUES (?, ?)',
        ['yellow', result.affectedRows + ' ticket(s) auto-moved to pending (12h deadline exceeded)']
      ).catch(()=>{});
      console.log('[AutoPending]', result.affectedRows, 'ticket(s) moved to pending');
    }
  } catch (err) {
    console.warn('[AutoPending] Error:', err.message);
  }
}

// ── Boot ────────────────────────────────────────────────────
async function start() {
  await testConnection();
  await runMigrations();
  await ensureAdmin();
  // Run auto-pending every 30 minutes
  runAutoPending();
  setInterval(runAutoPending, 30 * 60 * 1000);

  app.listen(PORT, () => {
    console.log('\n  HelpDesk Pro  →  http://localhost:' + PORT);
    console.log('  Login: ' + (process.env.ADMIN_EMAIL || 'itadmin@ktmj.org') + ' / ' + (process.env.ADMIN_PASSWORD || 'Admin@1234') + '\n');
  });
}

start();
