-- ============================================================
-- HelpDesk Pro - Migration v2
-- Run: mysql -u root -p helpdesk_db < migrate.sql
-- ============================================================
USE helpdesk_db;

ALTER TABLE tickets ADD COLUMN IF NOT EXISTS department    VARCHAR(100) AFTER category;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS forwarded_at  TIMESTAMP NULL AFTER ticket_date;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS completed_at  TIMESTAMP NULL AFTER forwarded_at;

CREATE TABLE IF NOT EXISTS attachments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ticket_id   VARCHAR(20) NOT NULL,
  filename    VARCHAR(255) NOT NULL,
  size        INT DEFAULT 0,
  uploader_id INT,
  uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
  FOREIGN KEY (uploader_id) REFERENCES users(id) ON DELETE SET NULL
);

SELECT 'Migration v2 complete!' AS status;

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
);

SELECT 'Migration v3 complete (notifications added)!' AS status;
