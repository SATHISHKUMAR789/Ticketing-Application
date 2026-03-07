// routes/notifications.js - Real-time SSE push notifications
const express = require('express');
const { pool } = require('../db');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();

// In-memory SSE client registry: userId -> res
const clients = new Map();

// ── SSE stream endpoint ──────────────────────────────────────
router.get('/stream', (req, res) => {
  // EventSource can't send Authorization header — accept token via query param
  const token = req.query.token || req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).end();

  const jwt = require('jsonwebtoken');
  let user;
  try {
    user = jwt.verify(token, process.env.JWT_SECRET || 'ktmj_secret_2024');
  } catch (e) {
    return res.status(401).end();
  }
  req.user = user;
  res.setHeader('Content-Type',  'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection',    'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const userId = Number(req.user.id);
  clients.set(userId, res);

  // Send connected confirmation
  res.write(`data: ${JSON.stringify({ type: 'connected', userId })}\n\n`);

  // Send unread count immediately (safe — table may not exist yet)
  pool.query(
    'SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0',
    [Number(userId)]
  ).then(([rows]) => {
    const cnt = rows?.[0]?.cnt || 0;
    res.write(`data: ${JSON.stringify({ type: 'unread_count', count: cnt })}\n\n`);
  }).catch(() => {
    res.write(`data: ${JSON.stringify({ type: 'unread_count', count: 0 })}\n\n`);
  });

  // Heartbeat every 25s to keep connection alive
  const heartbeat = setInterval(() => {
    res.write(': ping\n\n');
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(Number(userId));
  });
});

// ── Push a notification to a specific user ───────────────────
async function pushToUser(userId, notification) {
  if (!userId) return;
  try {
    // Persist to DB
    await pool.query(
      'INSERT INTO notifications (user_id, type, title, body, ticket_id) VALUES (?, ?, ?, ?, ?)',
      [userId, notification.type, notification.title, notification.body, notification.ticketId || null]
    );
    // Push via SSE if user is connected
    const uid = Number(userId);
    const client = clients.get(uid);
    if (client) {
      client.write(`data: ${JSON.stringify({ type: 'notification', ...notification })}\n\n`);
      const [[cnt]] = await pool.query(
        'SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND is_read = 0', [uid]
      );
      client.write(`data: ${JSON.stringify({ type: 'unread_count', count: cnt.c })}\n\n`);
    }
  } catch (err) {
    console.warn('[Push] Error:', err.message);
  }
}

// ── GET /api/notifications - fetch user's notifications ──────
router.get('/', authMiddleware, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT * FROM notifications WHERE user_id = ?
       ORDER BY created_at DESC LIMIT 50`,
      [req.user.id]
    );
    // Always return an array
    res.json(Array.isArray(rows) ? rows : []);
  } catch (err) {
    // Table may not exist yet — return empty array, not an error object
    console.warn('[Notifications] GET error (table may not exist yet):', err.message);
    res.json([]);
  }
});

// ── POST /api/notifications/mark-read - mark all read ────────
router.post('/mark-read', authMiddleware, async (req, res) => {
  try {
    await pool.query(
      'UPDATE notifications SET is_read = 1 WHERE user_id = ?',
      [req.user.id]
    );
    const client = clients.get(req.user.id);
    if (client) client.write(`data: ${JSON.stringify({ type: 'unread_count', count: 0 })}\n\n`);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = { router, pushToUser, clients };
