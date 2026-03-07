// routes/conversations.js - Ticket Conversations + push notifications
const express = require('express');
const { pool } = require('../db');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

// GET /api/conversations/:ticketId
router.get('/:ticketId', async (req, res) => {
  try {
    const ticketId = req.params.ticketId;
    const [ticket] = await pool.query(
      'SELECT requester_id, assigned_to_id FROM tickets WHERE id = ?', [ticketId]
    );
    if (ticket.length === 0) return res.status(404).json({ error: 'Ticket not found' });
    const t = ticket[0];
    // Allow requester, assigned user, or admin
    if (req.user.role !== 'Admin' &&
        t.requester_id !== req.user.id &&
        t.assigned_to_id !== req.user.id)
      return res.status(403).json({ error: 'Access denied' });

    const [messages] = await pool.query(
      `SELECT id, author, author_id, role, message, sent_at
       FROM conversations WHERE ticket_id = ? ORDER BY sent_at ASC`,
      [ticketId]
    );
    res.json(messages);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/conversations/:ticketId - send message + push notification
router.post('/:ticketId', async (req, res) => {
  try {
    const ticketId = req.params.ticketId;
    const { message } = req.body;
    if (!message?.trim()) return res.status(400).json({ error: 'Message required' });

    const [ticketRows] = await pool.query(
      `SELECT t.id, t.title, t.requester_id, t.assigned_to_id, t.status,
              r.name AS requester_name, a.name AS assigned_name,
              r.id AS req_id, a.id AS asgn_id, a.role AS asgn_role
       FROM tickets t
       LEFT JOIN users r ON t.requester_id  = r.id
       LEFT JOIN users a ON t.assigned_to_id = a.id
       WHERE t.id = ?`, [ticketId]
    );
    if (ticketRows.length === 0) return res.status(404).json({ error: 'Ticket not found' });
    const ticket = ticketRows[0];

    // Access check
    if (req.user.role !== 'Admin' &&
        ticket.requester_id !== req.user.id &&
        ticket.assigned_to_id !== req.user.id)
      return res.status(403).json({ error: 'Access denied' });

    // Save message
    const [result] = await pool.query(
      `INSERT INTO conversations (ticket_id, author, author_id, role, message)
       VALUES (?, ?, ?, ?, ?)`,
      [ticketId, req.user.name, req.user.id, req.user.role, message.trim()]
    );

    // Re-open ticket if closed/resolved when user replies
    if (req.user.role !== 'Admin' && ['closed','resolved'].includes(ticket.status)) {
      await pool.query("UPDATE tickets SET status = 'open' WHERE id = ?", [ticketId]);
    }
    await pool.query('UPDATE tickets SET updated_at = NOW() WHERE id = ?', [ticketId]);

    // ── Push notifications ───────────────────────────────────
    const { pushToUser } = require('./notifications');
    const sender  = req.user.name;
    const snippet = message.trim().length > 60
      ? message.trim().substring(0, 60) + '…'
      : message.trim();

    if (req.user.role === 'Admin') {
      // Admin → notify the ticket requester AND assigned user (if different)
      const targets = new Set();
      if (ticket.requester_id)   targets.add(ticket.requester_id);
      if (ticket.assigned_to_id && ticket.assigned_to_id !== ticket.requester_id)
        targets.add(ticket.assigned_to_id);

      for (const uid of targets) {
        await pushToUser(uid, {
          type:     'message',
          title:    `💬 New reply on ${ticketId}`,
          body:     `${sender}: ${snippet}`,
          ticketId: ticketId,
        });
      }
    } else {
      // User/assigned → notify admin(s)
      const [admins] = await pool.query(
        "SELECT id FROM users WHERE role = 'Admin' AND status = 'Active'"
      );
      for (const admin of admins) {
        await pushToUser(admin.id, {
          type:     'message',
          title:    `💬 Reply on ${ticketId} from ${sender}`,
          body:     snippet,
          ticketId: ticketId,
        });
      }
    }

    res.status(201).json({
      id:        result.insertId,
      author:    req.user.name,
      author_id: req.user.id,
      role:      req.user.role,
      message:   message.trim(),
      sent_at:   new Date().toISOString(),
    });
  } catch (err) {
    console.error('Conversation error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
