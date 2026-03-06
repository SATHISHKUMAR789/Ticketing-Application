// routes/conversations.js - Ticket Conversations
const express = require('express');
const { pool } = require('../db');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

// GET /api/conversations/:ticketId - Get all messages for a ticket
router.get('/:ticketId', async (req, res) => {
  try {
    const ticketId = req.params.ticketId;

    // Verify ticket access
    const [ticket] = await pool.query('SELECT requester_id FROM tickets WHERE id = ?', [ticketId]);
    if (ticket.length === 0) return res.status(404).json({ error: 'Ticket not found' });
    if (req.user.role !== 'Admin' && ticket[0].requester_id !== req.user.id)
      return res.status(403).json({ error: 'Access denied' });

    const [messages] = await pool.query(
      `SELECT id, author, author_id, role, message, sent_at
       FROM conversations
       WHERE ticket_id = ?
       ORDER BY sent_at ASC`,
      [ticketId]
    );
    res.json(messages);
  } catch (err) {
    console.error('Get conversations error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/conversations/:ticketId - Add a message
router.post('/:ticketId', async (req, res) => {
  try {
    const ticketId = req.params.ticketId;
    const { message } = req.body;
    if (!message?.trim()) return res.status(400).json({ error: 'Message required' });

    // Verify ticket access
    const [ticket] = await pool.query('SELECT requester_id, status FROM tickets WHERE id = ?', [ticketId]);
    if (ticket.length === 0) return res.status(404).json({ error: 'Ticket not found' });
    if (req.user.role !== 'Admin' && ticket[0].requester_id !== req.user.id)
      return res.status(403).json({ error: 'Access denied' });

    const [result] = await pool.query(
      `INSERT INTO conversations (ticket_id, author, author_id, role, message)
       VALUES (?, ?, ?, ?, ?)`,
      [ticketId, req.user.name, req.user.id, req.user.role, message.trim()]
    );

    // Re-open ticket if closed/resolved when user replies
    if (req.user.role === 'User' && ['closed','resolved'].includes(ticket[0].status)) {
      await pool.query('UPDATE tickets SET status = "open" WHERE id = ?', [ticketId]);
    }

    // Update ticket updated_at
    await pool.query('UPDATE tickets SET updated_at = NOW() WHERE id = ?', [ticketId]);

    res.status(201).json({
      id:        result.insertId,
      author:    req.user.name,
      author_id: req.user.id,
      role:      req.user.role,
      message:   message.trim(),
      sent_at:   new Date().toISOString(),
    });
  } catch (err) {
    console.error('Post conversation error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
