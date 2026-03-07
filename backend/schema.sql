-- ============================================================
-- HelpDesk Pro - MySQL Database Schema
-- Run this file to set up the database
-- mysql -u root -p < schema.sql
-- ============================================================

CREATE DATABASE IF NOT EXISTS helpdesk_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE helpdesk_db;

-- ============================================================
-- USERS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS users (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(100) NOT NULL,
  email       VARCHAR(150) NOT NULL UNIQUE,
  password    VARCHAR(255) NOT NULL,
  role        ENUM('Admin','User') NOT NULL DEFAULT 'User',
  status      ENUM('Active','Inactive') NOT NULL DEFAULT 'Active',
  department  VARCHAR(100),
  tickets_count    INT DEFAULT 0,
  resolved_count   INT DEFAULT 0,
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- ============================================================
-- TICKETS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS tickets (
  id          VARCHAR(20) PRIMARY KEY,
  title       VARCHAR(255) NOT NULL,
  description TEXT,
  status      ENUM('open','pending','resolved','closed') NOT NULL DEFAULT 'open',
  priority    ENUM('critical','high','medium','low') NOT NULL DEFAULT 'medium',
  category    VARCHAR(100) NOT NULL,
  requester   VARCHAR(100),
  requester_id INT,
  assigned_to VARCHAR(100) DEFAULT 'IT Admin',
  assigned_to_id INT,
  agent_color VARCHAR(20) DEFAULT '#7b5cfa',
  department  VARCHAR(100),
  ticket_date  DATE,
  forwarded_at  TIMESTAMP NULL,
  completed_at  TIMESTAMP NULL,
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (assigned_to_id) REFERENCES users(id) ON DELETE SET NULL
);

-- ============================================================
-- TICKET COUNTER TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS ticket_counter (
  id      INT PRIMARY KEY DEFAULT 1,
  counter INT NOT NULL DEFAULT 1
);
INSERT INTO ticket_counter (id, counter) VALUES (1, 1)
  ON DUPLICATE KEY UPDATE counter = counter;

-- ============================================================
-- CONVERSATIONS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS conversations (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  ticket_id  VARCHAR(20) NOT NULL,
  author     VARCHAR(100) NOT NULL,
  author_id  INT,
  role       ENUM('Admin','User') NOT NULL,
  message    TEXT NOT NULL,
  sent_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE SET NULL
);

-- ============================================================
-- ACTIVITY LOG TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS activity_log (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  dot_color  VARCHAR(20) DEFAULT 'blue',
  message    TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- ATTACHMENTS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS attachments (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  ticket_id   VARCHAR(20) NOT NULL,
  filename    VARCHAR(255) NOT NULL,
  size        INT DEFAULT 0,
  uploader_id INT,
  uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
  FOREIGN KEY (uploader_id) REFERENCES users(id) ON DELETE SET NULL
);

-- ============================================================
-- INDEXES
-- ============================================================
CREATE INDEX idx_tickets_status   ON tickets(status);
CREATE INDEX idx_tickets_assigned ON tickets(assigned_to);
CREATE INDEX idx_tickets_requester ON tickets(requester_id);
CREATE INDEX idx_conversations_ticket ON conversations(ticket_id);
CREATE INDEX idx_activity_created ON activity_log(created_at DESC);

-- ============================================================
-- ADMIN USER IS AUTO-CREATED BY THE SERVER ON FIRST START
-- DO NOT insert admin here - server.js handles it with a correct bcrypt hash
-- Default credentials are set in backend/.env:
--   ADMIN_EMAIL=itadmin@ktmj.org
--   ADMIN_PASSWORD=Admin@1234
-- ============================================================
