// routes/tickets.js - Tickets CRUD
const express = require('express');
const { pool } = require('../db');
const { authMiddleware, adminOnly } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

// Helper: generate next ticket ID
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

// GET /api/tickets - All tickets (admin) or own tickets (user)
router.get('/', async (req, res) => {
  try {
    const { status, priority, category, search } = req.query;
    let query = `SELECT t.*, 
                   u.email as assigned_email,
                   u.role  as assigned_role
                 FROM tickets t
                 LEFT JOIN users u ON t.assigned_to_id = u.id`;
    const params = [];
    const conditions = [];

    if (req.user.role !== 'Admin') {
      conditions.push('t.requester_id = ?');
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
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/tickets/stats - Dashboard stats (admin only)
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
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/tickets/:id
router.get('/:id', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT t.*, u.email as assigned_email, u.role as assigned_role
      FROM tickets t
      LEFT JOIN users u ON t.assigned_to_id = u.id
      WHERE t.id = ?`, [req.params.id]);

    if (rows.length === 0) return res.status(404).json({ error: 'Ticket not found' });

    const ticket = rows[0];
    // Non-admin can only view their own tickets
    if (req.user.role !== 'Admin' && ticket.requester_id !== req.user.id)
      return res.status(403).json({ error: 'Access denied' });

    res.json(ticket);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/tickets - Create ticket
router.post('/', async (req, res) => {
  try {
    const { title, description, category, priority } = req.body;
    if (!title || !category) return res.status(400).json({ error: 'Title and category required' });

    const ticketId = await nextTicketId();
    const today    = new Date().toISOString().slice(0, 10);

    // Find admin user id
    const [adminRows] = await pool.query(
      'SELECT id FROM users WHERE email = ? OR role = "Admin" ORDER BY id LIMIT 1',
      [process.env.ADMIN_EMAIL || 'itadmin@ktmj.org']
    );
    const adminId   = adminRows[0]?.id || null;
    const adminName = 'IT Admin';

    const department = (req.body.department || '').trim();

    await pool.query(`
      INSERT INTO tickets
        (id, title, description, status, priority, category, department,
         requester, requester_id, assigned_to, assigned_to_id, agent_color, ticket_date)
      VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, '#7b5cfa', ?)`,
      [ticketId, title.trim(), description?.trim() || '', priority || 'medium',
       category, department, req.user.name, req.user.id, adminName, adminId, today]
    );

    // Update user ticket count
    await pool.query('UPDATE users SET tickets_count = tickets_count + 1 WHERE id = ?', [req.user.id]);

    await pool.query(
      'INSERT INTO activity_log (dot_color, message) VALUES (?, ?)',
      ['blue', `New ticket <strong>${ticketId}</strong> submitted by ${req.user.name}`]
    );

    res.status(201).json({ id: ticketId, message: 'Ticket created successfully' });
  } catch (err) {
    console.error('Create ticket error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// PUT /api/tickets/:id/status - Update status (admin only)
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

    await pool.query(
      'INSERT INTO activity_log (dot_color, message) VALUES (?, ?)',
      ['yellow', `<strong>${req.params.id}</strong> status changed to ${status}`]
    );

    res.json({ message: 'Status updated' });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// PUT /api/tickets/:id/assign - Assign/Forward ticket (admin only)
router.put('/:id/assign', adminOnly, async (req, res) => {
  try {
    const { assignTo, assignToId } = req.body;
    if (!assignTo) return res.status(400).json({ error: 'Assign to name required' });

    const [prev] = await pool.query('SELECT assigned_to FROM tickets WHERE id = ?', [req.params.id]);
    if (prev.length === 0) return res.status(404).json({ error: 'Ticket not found' });

    await pool.query(
      'UPDATE tickets SET assigned_to = ?, assigned_to_id = ? WHERE id = ?',
      [assignTo, assignToId || null, req.params.id]
    );

    await pool.query(
      'INSERT INTO activity_log (dot_color, message) VALUES (?, ?)',
      ['blue', `<strong>${req.params.id}</strong> forwarded from ${prev[0].assigned_to} → <strong>${assignTo}</strong>`]
    );

    res.json({ message: `Ticket assigned to ${assignTo}` });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// DELETE /api/tickets/:id (admin only)
router.delete('/:id', adminOnly, async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT id FROM tickets WHERE id = ?', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Ticket not found' });
    await pool.query('DELETE FROM tickets WHERE id = ?', [req.params.id]);
    res.json({ message: 'Ticket deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/tickets/:id/attachments - Upload files (stored in uploads/ folder)
const path = require('path');
const fs   = require('fs');

router.post('/:id/attachments', authMiddleware, async (req, res) => {
  try {
    const ticketId = req.params.id;
    const [rows] = await pool.query('SELECT requester_id FROM tickets WHERE id = ?', [ticketId]);
    if (rows.length === 0) return res.status(404).json({ error: 'Ticket not found' });
    if (req.user.role !== 'Admin' && rows[0].requester_id !== req.user.id)
      return res.status(403).json({ error: 'Access denied' });

    // Save uploaded files to disk
    const uploadDir = path.join(__dirname, '../../uploads', ticketId);
    fs.mkdirSync(uploadDir, { recursive: true });

    const saved = [];
    if (req.files && Array.isArray(req.files)) {
      for (const file of req.files) {
        const dest = path.join(uploadDir, file.originalname);
        fs.writeFileSync(dest, file.buffer);
        saved.push({ name: file.originalname, size: file.size });

        // Store in DB attachments table if it exists
        await pool.query(
          'INSERT IGNORE INTO attachments (ticket_id, filename, size, uploader_id) VALUES (?, ?, ?, ?)',
          [ticketId, file.originalname, file.size, req.user.id]
        ).catch(() => {}); // ignore if table doesn't exist yet
      }
    }

    res.json({ message: 'Files uploaded', count: saved.length, files: saved });
  } catch (err) {
    console.error('Attachment upload error:', err);
    res.status(500).json({ error: 'Upload failed' });
  }
});

module.exports = router;
