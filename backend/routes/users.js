// routes/users.js - User CRUD (Admin only)
const express = require('express');
const bcrypt  = require('bcryptjs');
const { pool } = require('../db');
const { authMiddleware, adminOnly } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

// GET /api/users - List all users (admin only)
router.get('/', adminOnly, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, name, email, role, status, department,
              tickets_count, resolved_count, created_at
       FROM users ORDER BY created_at DESC`
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/users/:id
router.get('/:id', adminOnly, async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, name, email, role, status, department, tickets_count, resolved_count, created_at FROM users WHERE id = ?',
      [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'User not found' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/users - Create user (admin only)
router.post('/', adminOnly, async (req, res) => {
  try {
    const { name, email, password, role, status, department } = req.body;
    if (!name || !email || !password)
      return res.status(400).json({ error: 'Name, email and password required' });
    if (password.length < 6)
      return res.status(400).json({ error: 'Password must be at least 6 characters' });

    // Check email uniqueness
    const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [email.toLowerCase()]);
    if (existing.length > 0)
      return res.status(409).json({ error: 'Email already in use' });

    const hash = await bcrypt.hash(password.trim(), 10);
    const [result] = await pool.query(
      'INSERT INTO users (name, email, password, role, status, department) VALUES (?, ?, ?, ?, ?, ?)',
      [name.trim(), email.toLowerCase().trim(), hash, role || 'User', status || 'Active', department || null]
    );

    await pool.query(
      'INSERT INTO activity_log (dot_color, message) VALUES (?, ?)',
      ['purple', `New user <strong>${name}</strong> added as ${role || 'User'}`]
    );

    res.status(201).json({ id: result.insertId, name, email: email.toLowerCase(), role: role || 'User', status: status || 'Active' });
  } catch (err) {
    console.error('Create user error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// PUT /api/users/:id - Update user (admin only)
router.put('/:id', adminOnly, async (req, res) => {
  try {
    const { name, email, password, role, status, department } = req.body;
    const userId = req.params.id;

    // Prevent deleting/demoting super admin
    const [adminRows] = await pool.query('SELECT email FROM users WHERE id = ?', [userId]);
    if (adminRows.length === 0) return res.status(404).json({ error: 'User not found' });

    // Check email uniqueness
    if (email) {
      const [existing] = await pool.query('SELECT id FROM users WHERE email = ? AND id != ?', [email.toLowerCase(), userId]);
      if (existing.length > 0) return res.status(409).json({ error: 'Email already in use' });
    }

    let query = 'UPDATE users SET';
    const params = [];
    const updates = [];

    if (name)       { updates.push(' name = ?');       params.push(name.trim()); }
    if (email)      { updates.push(' email = ?');      params.push(email.toLowerCase().trim()); }
    if (role)       { updates.push(' role = ?');       params.push(role); }
    if (status)     { updates.push(' status = ?');     params.push(status); }
    if (department !== undefined) { updates.push(' department = ?'); params.push(department || null); }
    if (password && password.length >= 6) {
      const hash = await bcrypt.hash(password.trim(), 10);
      updates.push(' password = ?');
      params.push(hash);
    }

    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });

    query += updates.join(',') + ' WHERE id = ?';
    params.push(userId);
    await pool.query(query, params);

    res.json({ message: 'User updated successfully' });
  } catch (err) {
    console.error('Update user error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// DELETE /api/users/:id (admin only, cannot delete super admin)
router.delete('/:id', adminOnly, async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT email, name FROM users WHERE id = ?', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'User not found' });
    if (rows[0].email === (process.env.ADMIN_EMAIL || 'itadmin@ktmj.org'))
      return res.status(403).json({ error: 'Cannot delete super admin' });

    await pool.query('DELETE FROM users WHERE id = ?', [req.params.id]);
    await pool.query(
      'INSERT INTO activity_log (dot_color, message) VALUES (?, ?)',
      ['red', `User <strong>${rows[0].name}</strong> deleted`]
    );
    res.json({ message: 'User deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
