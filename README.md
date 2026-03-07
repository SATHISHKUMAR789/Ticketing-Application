# 🎫 KTMJ Support Portal — Full Stack Application

A complete IT Help Desk ticketing system built with **Express.js**, **MySQL**, and **Vanilla JavaScript**.

---

## 📁 Project Structure

```
helpdesk/
├── backend/
│   ├── server.js              # Express app entry point
│   ├── db.js                  # MySQL connection pool
│   ├── schema.sql             # Database schema + seed data
│   ├── package.json
│   ├── .env                   # Environment variables (edit this)
│   ├── middleware/
│   │   └── auth.js            # JWT authentication middleware
│   └── routes/
│       ├── auth.js            # POST /api/auth/login, GET /api/auth/me
│       ├── users.js           # GET/POST/PUT/DELETE /api/users
│       ├── tickets.js         # GET/POST/PUT/DELETE /api/tickets
│       ├── conversations.js   # GET/POST /api/conversations/:ticketId
│       └── activity.js        # GET /api/activity
└── frontend/
    └── public/
        ├── index.html         # Single-page app
        ├── css/
        │   └── style.css      # Dark theme styles
        └── js/
            ├── api.js         # API client (fetch wrapper)
            └── app.js         # All frontend logic
```

---

## ⚡ Quick Start

### 1. Install MySQL and create the database

```bash
mysql -u root -p < backend/schema.sql
```

### 2. Configure environment

```bash
cd backend
cp .env.example .env
# Edit .env with your MySQL credentials
```

### 3. Install dependencies and start

```bash
cd backend
npm install
npm start
```

Open **http://localhost:5000** in your browser.

---

## 🔑 Default Login

| Role  | Email               | Password   |
|-------|---------------------|------------|
| Admin | itadmin@ktmj.org    | Admin@1234 |

The admin account is auto-created on first server start from `.env` values.

---

## 🛠 Tech Stack

| Layer     | Technology           |
|-----------|----------------------|
| Backend   | Node.js + Express.js |
| Database  | MySQL 8+ (mysql2)    |
| Auth      | JWT (jsonwebtoken)   |
| Passwords | bcryptjs             |
| Frontend  | Vanilla JS + Fetch API |
| Styling   | Custom CSS (dark theme) |

---

## 📡 API Reference

### Auth
| Method | Endpoint         | Access | Description        |
|--------|------------------|--------|--------------------|
| POST   | /api/auth/login  | Public | Login, get JWT     |
| GET    | /api/auth/me     | Auth   | Get current user   |

### Tickets
| Method | Endpoint                  | Access    | Description              |
|--------|---------------------------|-----------|--------------------------|
| GET    | /api/tickets              | Auth      | List tickets             |
| GET    | /api/tickets/stats        | Admin     | Dashboard stats          |
| GET    | /api/tickets/:id          | Auth      | Get single ticket        |
| POST   | /api/tickets              | Auth      | Create ticket            |
| PUT    | /api/tickets/:id/status   | Admin     | Update status            |
| PUT    | /api/tickets/:id/assign   | Admin     | Forward/reassign ticket  |
| DELETE | /api/tickets/:id          | Admin     | Delete ticket            |

### Users
| Method | Endpoint       | Access | Description     |
|--------|----------------|--------|-----------------|
| GET    | /api/users     | Admin  | List all users  |
| GET    | /api/users/:id | Admin  | Get single user |
| POST   | /api/users     | Admin  | Create user     |
| PUT    | /api/users/:id | Admin  | Update user     |
| DELETE | /api/users/:id | Admin  | Delete user     |

### Conversations
| Method | Endpoint                       | Access | Description             |
|--------|--------------------------------|--------|-------------------------|
| GET    | /api/conversations/:ticketId   | Auth   | Get ticket messages     |
| POST   | /api/conversations/:ticketId   | Auth   | Send a message          |

### Activity
| Method | Endpoint       | Access | Description        |
|--------|----------------|--------|--------------------|
| GET    | /api/activity  | Admin  | Recent activity log |

---

## 🔐 Role-Based Access

**Admin:**
- View all tickets, users, kanban board
- Create/edit/delete users
- Forward/reassign tickets
- Update ticket status
- View activity log

**User:**
- Submit tickets (auto-assigned to IT Admin)
- View own tickets and their status
- Read/send messages in their own tickets

---

## 🗄 Database Tables

- `users` — system users with roles, hashed passwords
- `tickets` — support tickets with status, priority, category
- `conversations` — per-ticket message threads
- `activity_log` — audit trail of actions
- `ticket_counter` — atomic ticket ID counter (TKT-0001...)

---

## 🚀 Production Tips

1. Change `JWT_SECRET` to a long random string
2. Set `NODE_ENV=production`
3. Use a process manager: `npm install -g pm2 && pm2 start server.js`
4. Put Nginx in front for HTTPS
5. Use environment variables instead of `.env` file in production
