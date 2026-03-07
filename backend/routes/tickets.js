// routes/tickets.js - KTMJ Support Tickets CRUD
const express = require('express');
const { pool } = require('../db');
const { authMiddleware, adminOnly } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

// Async push - always awaited so errors surface properly
async function push(userId, notif) {
  if (!userId) return;
  try {
    const { pushToUser } = require('./notifications');
    await pushToUser(userId, notif);
  } catch(e) {
    console.warn('[Push] tickets.js push error:', e.message);
  }
}

// ── Generate next ticket ID ─────────────────────────────────
async function nextTicketId() {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT counter FROM ticket_counter WHERE id = 1 FOR UPDATE');
    const counter = rows[0].counter;
    await conn.query('UPDATE ticket_counter SET counter = counter + 1 WHERE id = 1');
    await conn.commit();
    return 'TKT-' + String(counter).padStart(4, '0');
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// ── GET /api/tickets  (Admin = all, User = own + assigned) ──
router.get('/', async (req, res) => {
  try {
    const { status, priority, category, search, assigned } = req.query;
    let query = `SELECT t.*,
                   u.email as assigned_email,
                   u.role  as assigned_role
                 FROM tickets t
                 LEFT JOIN users u ON t.assigned_to_id = u.id`;
    const params = [];
    const conditions = [];

    if (req.user.role !== 'Admin') {
      // User sees own tickets OR tickets forwarded to them
      conditions.push('(t.requester_id = ? OR t.assigned_to_id = ?)');
      params.push(req.user.id, req.user.id);
    }
    if (assigned === 'me') {
      conditions.push('t.assigned_to_id = ?');
      params.push(req.user.id);
    }
    if (status)   { conditions.push('t.status = ?');   params.push(status); }
    if (priority) { conditions.push('t.priority = ?'); params.push(priority); }
    if (category) { conditions.push('t.category = ?'); params.push(category); }
    if (search)   {
      conditions.push('(t.title LIKE ? OR t.id LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }

    if (conditions.length) query += ' WHERE ' + conditions.join(' AND ');
    query += ' ORDER BY t.created_at DESC';

    const [rows] = await pool.query(query, params);
    res.json(rows);
  } catch (err) {
    console.error('Get tickets error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/tickets/stats ──────────────────────────────────
router.get('/stats', adminOnly, async (req, res) => {
  try {
    const [[totals]] = await pool.query(`
      SELECT
        COUNT(*) as total,
        SUM(status = 'open') as open_count,
        SUM(status = 'pending') as pending_count,
        SUM(status = 'closed' OR status = 'resolved') as closed_count
      FROM tickets
    `);
    res.json(totals);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/tickets/next-id ────────────────────────────────
router.get('/next-id', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT counter FROM ticket_counter WHERE id = 1');
    const counter = rows[0]?.counter || 1;
    res.json({ next: 'TKT-' + String(counter).padStart(4, '0') });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/tickets/my-tasks  (tickets forwarded to me) ────
router.get('/my-tasks', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT t.*, u.email as assigned_email
      FROM tickets t
      LEFT JOIN users u ON t.assigned_to_id = u.id
      WHERE t.assigned_to_id = ?
        AND t.status NOT IN ('closed')
      ORDER BY
        CASE t.status WHEN 'open' THEN 1 WHEN 'pending' THEN 2 WHEN 'resolved' THEN 3 ELSE 4 END,
        t.created_at DESC
    `, [req.user.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/tickets/:id ────────────────────────────────────
router.get('/:id', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT t.*, u.email as assigned_email, u.role as assigned_role
      FROM tickets t
      LEFT JOIN users u ON t.assigned_to_id = u.id
      WHERE t.id = ?`, [req.params.id]);

    if (rows.length === 0) return res.status(404).json({ error: 'Ticket not found' });
    const ticket = rows[0];

    // Non-admin can view if they submitted it OR it is assigned to them
    if (req.user.role !== 'Admin' &&
        ticket.requester_id !== req.user.id &&
        ticket.assigned_to_id !== req.user.id) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json(ticket);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/tickets ───────────────────────────────────────
router.post('/', async (req, res) => {
  try {
    const { title, description, category, priority, department } = req.body;
    if (!title || !title.trim()) return res.status(400).json({ error: 'Title is required' });
    if (!category)               return res.status(400).json({ error: 'Category is required' });

    const ticketId = await nextTicketId();
    const today    = new Date().toISOString().slice(0, 10);

    const [adminRows] = await pool.query(
      'SELECT id, name FROM users WHERE role = "Admin" ORDER BY id LIMIT 1'
    );
    const adminId   = adminRows[0]?.id   || null;
    const adminName = adminRows[0]?.name || 'IT Admin';
    const deptVal   = (department || '').trim();

    try {
      await pool.query(
        `INSERT INTO tickets
           (id, title, description, status, priority, category, department,
            requester, requester_id, assigned_to, assigned_to_id, agent_color, ticket_date)
         VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, '#7b5cfa', ?)`,
        [ticketId, title.trim(), (description||'').trim(), priority || 'medium',
         category, deptVal, req.user.name, req.user.id, adminName, adminId, today]
      );
    } catch (insertErr) {
      if (insertErr.code === 'ER_BAD_FIELD_ERROR' && insertErr.message.includes('department')) {
        await pool.query(
          `INSERT INTO tickets
             (id, title, description, status, priority, category,
              requester, requester_id, assigned_to, assigned_to_id, agent_color, ticket_date)
           VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, '#7b5cfa', ?)`,
          [ticketId, title.trim(), (description||'').trim(), priority || 'medium',
           category, req.user.name, req.user.id, adminName, adminId, today]
        );
      } else throw insertErr;
    }

    await pool.query('UPDATE users SET tickets_count = tickets_count + 1 WHERE id = ?', [req.user.id]).catch(()=>{});
    await pool.query('INSERT INTO activity_log (dot_color, message) VALUES (?, ?)',
      ['blue', 'New ticket ' + ticketId + ' submitted by ' + req.user.name]).catch(()=>{});

    res.status(201).json({ id: ticketId, message: 'Ticket created successfully' });
  } catch (err) {
    console.error('Create ticket error:', err.message);
    res.status(500).json({ error: err.message || 'Server error' });
  }
});

// ── PUT /api/tickets/:id/status ─────────────────────────────
router.put('/:id/status', adminOnly, async (req, res) => {
  try {
    const { status } = req.body;
    if (!['open','pending','resolved','closed'].includes(status))
      return res.status(400).json({ error: 'Invalid status' });

    await pool.query('UPDATE tickets SET status = ? WHERE id = ?', [status, req.params.id]);

    if (status === 'resolved' || status === 'closed') {
      const [t] = await pool.query('SELECT requester_id FROM tickets WHERE id = ?', [req.params.id]);
      if (t[0]?.requester_id) {
        await pool.query('UPDATE users SET resolved_count = resolved_count + 1 WHERE id = ?', [t[0].requester_id]);
      }
    }
    await pool.query('INSERT INTO activity_log (dot_color, message) VALUES (?, ?)',
      ['yellow', req.params.id + ' status changed to ' + status]).catch(()=>{});

    res.json({ message: 'Status updated' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── PUT /api/tickets/:id/assign ─────────────────────────────
router.put('/:id/assign', adminOnly, async (req, res) => {
  try {
    const { assignTo, assignToId } = req.body;
    if (!assignTo) return res.status(400).json({ error: 'Assign to name required' });

    const [prev] = await pool.query('SELECT assigned_to FROM tickets WHERE id = ?', [req.params.id]);
    if (prev.length === 0) return res.status(404).json({ error: 'Ticket not found' });

    // Set forwarded_at timestamp when admin forwards to another user
    await pool.query(
      'UPDATE tickets SET assigned_to = ?, assigned_to_id = ?, forwarded_at = NOW(), status = "open" WHERE id = ?',
      [assignTo, assignToId || null, req.params.id]
    );

    await pool.query('INSERT INTO activity_log (dot_color, message) VALUES (?, ?)',
      ['blue', req.params.id + ' forwarded from ' + prev[0].assigned_to + ' to ' + assignTo]).catch(()=>{});

    // Push notification to the newly assigned user
    if (assignToId) {
      await push(assignToId, {
        type:     'assigned',
        title:    `📌 Ticket assigned to you`,
        body:     `Admin forwarded ${req.params.id} to you. Please resolve within 12 hours.`,
        ticketId: req.params.id,
      });
    }

    res.json({ message: 'Ticket assigned to ' + assignTo });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── PUT /api/tickets/:id/complete  (user marks done) ────────
router.put('/:id/complete', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM tickets WHERE id = ?', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Ticket not found' });
    const ticket = rows[0];

    // Only the assigned user (or admin) can mark complete
    if (req.user.role !== 'Admin' && ticket.assigned_to_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the assigned user can complete this ticket' });
    }

    await pool.query(
      "UPDATE tickets SET status = 'resolved', completed_at = NOW() WHERE id = ?",
      [req.params.id]
    );

    // Add a system message to conversation
    await pool.query(
      'INSERT INTO conversations (ticket_id, author, author_id, role, message) VALUES (?, ?, ?, ?, ?)',
      [req.params.id, req.user.name, req.user.id, req.user.role,
       '✅ Task marked as completed by ' + req.user.name + '. Awaiting admin review.']
    ).catch(()=>{});

    await pool.query('INSERT INTO activity_log (dot_color, message) VALUES (?, ?)',
      ['green', req.params.id + ' completed by ' + req.user.name + ' — awaiting admin review']).catch(()=>{});

    // Push notification to all admins
    const [admins] = await pool.query("SELECT id FROM users WHERE role='Admin' AND status='Active'");
    for (const admin of admins) {
      await push(admin.id, {
        type:     'completed',
        title:    `✅ Task completed — ${req.params.id}`,
        body:     `${req.user.name} has completed ticket ${req.params.id}. Review and close if satisfied.`,
        ticketId: req.params.id,
      });
    }

    res.json({ message: 'Ticket marked as complete' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── DELETE /api/tickets/:id ─────────────────────────────────
router.delete('/:id', adminOnly, async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT id FROM tickets WHERE id = ?', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Ticket not found' });
    await pool.query('DELETE FROM tickets WHERE id = ?', [req.params.id]);
    res.json({ message: 'Ticket deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/tickets/:id/attachments ───────────────────────
const path = require('path');
const fs   = require('fs');

router.post('/:id/attachments', authMiddleware, async (req, res) => {
  try {
    const ticketId = req.params.id;
    const [rows] = await pool.query('SELECT requester_id, assigned_to_id FROM tickets WHERE id = ?', [ticketId]);
    if (rows.length === 0) return res.status(404).json({ error: 'Ticket not found' });
    if (req.user.role !== 'Admin' &&
        rows[0].requester_id !== req.user.id &&
        rows[0].assigned_to_id !== req.user.id)
      return res.status(403).json({ error: 'Access denied' });

    const uploadDir = path.join(__dirname, '../../uploads', ticketId);
    fs.mkdirSync(uploadDir, { recursive: true });

    const saved = [];
    if (req.files && Array.isArray(req.files)) {
      for (const file of req.files) {
        const dest = path.join(uploadDir, file.originalname);
        fs.writeFileSync(dest, file.buffer);
        saved.push({ name: file.originalname, size: file.size });
        await pool.query(
          'INSERT IGNORE INTO attachments (ticket_id, filename, size, uploader_id) VALUES (?, ?, ?, ?)',
          [ticketId, file.originalname, file.size, req.user.id]
        ).catch(()=>{});
      }
    }
    res.json({ message: 'Files uploaded', count: saved.length, files: saved });
  } catch (err) {
    res.status(500).json({ error: 'Upload failed' });
  }
});

module.exports = router;
