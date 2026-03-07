// js/app.js - KTMJ Support Portal Main App

/* ── State ─────────────────────────────────────────── */
let currentUser   = null;
let currentDetail = null;
let toastTimer    = null;
let sseSource     = null;   // Server-Sent Events connection
let notifOpen     = false;  // notification panel open

/* ── Init ──────────────────────────────────────────── */
window.addEventListener('DOMContentLoaded', async () => {
  const token = getToken();
  const user  = getUser();
  if (token && user) {
    currentUser = user;
    bootApp();
  }
});

function bootApp() {
  document.getElementById('loginPage').classList.add('hidden');
  document.getElementById('mainApp').style.display = 'flex';
  applyRoleUI();
  go('dashboard');
  startSSE();
}

function applyRoleUI() {
  const isAdmin = currentUser?.role === 'Admin';
  // Admin-only nav items
  ['nav-tickets','nav-kanban','nav-users','nav-detail'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = isAdmin ? '' : 'none';
  });
  // My Tasks: show for non-admin users (they get forwarded tickets)
  const myTasksNav = document.getElementById('nav-mytasks');
  if (myTasksNav) myTasksNav.style.display = isAdmin ? 'none' : '';

  document.getElementById('sideName').textContent  = currentUser?.name || '';
  document.getElementById('sideRole').textContent  = currentUser?.role === 'Admin' ? 'Administrator' : 'User';
  document.getElementById('sideAv').textContent    = getInitials(currentUser?.name || 'U');
  document.getElementById('greetName').textContent = (currentUser?.name || '').split(' ')[0];

  // Load task count badge for users
  if (!isAdmin) refreshMyTaskCount();
}

async function refreshMyTaskCount() {
  try {
    const tasks = await api.getMyTasks();
    const badge = document.getElementById('myTaskCount');
    if (badge) {
      const active = tasks.filter(t => t.status !== 'resolved' && t.status !== 'closed').length;
      badge.textContent = active;
      badge.style.display = active > 0 ? '' : 'none';
    }
  } catch (e) { /* silent */ }
}

/* ── Navigation ────────────────────────────────────── */
const pageTitles = {
  dashboard: 'Dashboard', tickets: 'All Tickets', create: 'Create Ticket',
  kanban: 'Kanban Board', detail: 'Ticket Detail', users: 'User Management',
  mytasks: 'My Tasks'
};

function go(page) {
  const adminOnlyPages = ['tickets','kanban','users'];
  if (adminOnlyPages.includes(page) && currentUser?.role !== 'Admin') {
    showToast('🔒 Admin access only','error'); return;
  }
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  const pg  = document.getElementById('page-' + page);
  const nav = document.getElementById('nav-' + page);
  if (pg)  pg.classList.add('active');
  if (nav) nav.classList.add('active');
  document.getElementById('pageTitle').textContent = pageTitles[page] || page;

  if (page === 'dashboard') loadDashboard();
  if (page === 'tickets')   loadTickets();
  if (page === 'kanban')    loadKanban();
  if (page === 'users')     loadUsers();
  if (page === 'create')    initCreate();
  if (page === 'mytasks')   loadMyTasks();
}

/* ── Auth ──────────────────────────────────────────── */
async function doLogin() {
  const email    = document.getElementById('loginEmail').value.trim().toLowerCase();
  const password = document.getElementById('loginPass').value.trim();
  if (!email || !password) { showToast('⚠️ Enter email and password','error'); return; }

  const btn = document.querySelector('#loginPage .btn-primary');
  btn.textContent = 'Signing in…'; btn.disabled = true;

  try {
    const data  = await api.login(email, password);
    currentUser = data.user;
    setToken(data.token);
    setUser(data.user);
    bootApp();
    showToast(`👋 Welcome back, ${data.user.name}!`, 'success');
  } catch (err) {
    showToast('❌ ' + err.message, 'error');
  } finally {
    btn.textContent = 'Sign In →'; btn.disabled = false;
  }
}

function doLogout() {
  if (sseSource) { sseSource.close(); sseSource = null; }
  clearToken();
  currentUser = null;
  document.getElementById('mainApp').style.display = 'none';
  document.getElementById('loginPage').classList.remove('hidden');
  document.getElementById('loginEmail').value = '';
  document.getElementById('loginPass').value  = '';
}

function toggleLoginPwd() {
  const inp = document.getElementById('loginPass');
  const ico = document.getElementById('loginPwdIcon');
  inp.type = inp.type === 'password' ? 'text' : 'password';
  ico.textContent = inp.type === 'password' ? '👁' : '🙈';
}

/* ── Dashboard ─────────────────────────────────────── */
async function loadDashboard() {
  if (currentUser?.role === 'Admin') {
    try {
      const [stats, activity] = await Promise.all([
        api.getTicketStats(),
        api.getActivity(10),
      ]);
      document.getElementById('statTotal').textContent   = stats.total || 0;
      document.getElementById('statOpen').textContent    = stats.open_count || 0;
      document.getElementById('statPending').textContent = stats.pending_count || 0;
      document.getElementById('statClosed').textContent  = stats.closed_count || 0;
      document.getElementById('openCount').textContent   = stats.open_count || 0;

      const feed = document.getElementById('activityFeed');
      if (feed) {
        feed.innerHTML = activity.length === 0
          ? '<div style="padding:20px;text-align:center;color:var(--text3);font-size:.82rem;">No activity yet.</div>'
          : activity.map(a => `
            <div class="act-item">
              <div class="act-dot ${a.dot_color}"></div>
              <div>
                <div class="act-text">${a.message}</div>
                <div class="act-time">${timeAgo(a.created_at)}</div>
              </div>
            </div>`).join('');
      }
      loadAdminDashPanel();
    } catch (err) { showToast('Failed to load dashboard: ' + err.message, 'error'); }
  } else {
    loadUserDashPanel();
  }
}

async function loadAdminDashPanel() {
  const panel = document.getElementById('roleDashPanel');
  if (!panel) return;
  try {
    const tickets = await api.getTickets({ status: 'open' });
    const adminTickets = tickets.filter(t => t.assigned_to === 'IT Admin');
    panel.innerHTML = `
      <div class="dash-card">
        <div class="dash-card-hdr">
          <h3>📥 Tickets Assigned to Admin</h3>
          <span class="link" onclick="go('tickets')">Manage all →</span>
        </div>
        ${adminTickets.length === 0
          ? `<div style="padding:24px;text-align:center;color:var(--text3);font-size:.83rem;">No open tickets assigned to admin.</div>`
          : `<table style="width:100%;border-collapse:collapse;">
              <thead><tr style="background:var(--surface2);">
                <th style="padding:9px 16px;text-align:left;font-size:.72rem;font-weight:700;color:var(--text3);text-transform:uppercase;">Ticket</th>
                <th style="padding:9px 16px;text-align:left;font-size:.72rem;font-weight:700;color:var(--text3);text-transform:uppercase;">Subject</th>
                <th style="padding:9px 16px;text-align:left;font-size:.72rem;font-weight:700;color:var(--text3);text-transform:uppercase;">From</th>
                <th style="padding:9px 16px;text-align:left;font-size:.72rem;font-weight:700;color:var(--text3);text-transform:uppercase;">Priority</th>
                <th style="padding:9px 16px;text-align:left;font-size:.72rem;font-weight:700;color:var(--text3);text-transform:uppercase;">Action</th>
              </tr></thead>
              <tbody>${adminTickets.map(t => `
                <tr style="border-top:1px solid var(--border);">
                  <td style="padding:10px 16px;"><span class="tid">${t.id}</span></td>
                  <td style="padding:10px 16px;font-size:.82rem;max-width:180px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${t.title}</td>
                  <td style="padding:10px 16px;font-size:.78rem;color:var(--text2);">${t.requester || '—'}</td>
                  <td style="padding:10px 16px;"><span class="badge badge-${t.priority}">${cap(t.priority)}</span></td>
                  <td style="padding:10px 16px;"><button class="btn btn-primary" style="padding:4px 12px;font-size:.72rem;" onclick="openDetail('${t.id}')">↪ Forward</button></td>
                </tr>`).join('')}
              </tbody>
            </table>`}
      </div>`;
  } catch (err) { console.error(err); }
}

async function loadUserDashPanel() {
  const panel = document.getElementById('roleDashPanel');
  if (!panel) return;
  try {
    const tickets = await api.getTickets();
    panel.innerHTML = `
      <div class="dash-card">
        <div class="dash-card-hdr">
          <h3>🎫 My Tickets</h3>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-secondary" style="padding:5px 13px;font-size:.75rem;" onclick="go('mytasks')">📌 My Tasks</button>
            <button class="btn btn-primary" style="padding:5px 13px;font-size:.75rem;" onclick="go('create')">➕ New Ticket</button>
          </div>
        </div>
        ${tickets.length === 0
          ? `<div style="padding:28px;text-align:center;">
              <div style="font-size:2rem;margin-bottom:8px;">📭</div>
              <div style="font-size:.85rem;font-weight:600;margin-bottom:4px;">No tickets yet</div>
              <div style="font-size:.78rem;color:var(--text2);margin-bottom:14px;">Submit a ticket and it will appear here</div>
              <button class="btn btn-primary" onclick="go('create')">➕ Create Ticket</button>
            </div>`
          : `<table style="width:100%;border-collapse:collapse;">
              <thead><tr style="background:var(--surface2);">
                <th style="padding:9px 14px;text-align:left;font-size:.72rem;font-weight:700;color:var(--text3);text-transform:uppercase;">Ticket</th>
                <th style="padding:9px 14px;text-align:left;font-size:.72rem;font-weight:700;color:var(--text3);text-transform:uppercase;">Subject</th>
                <th style="padding:9px 14px;text-align:left;font-size:.72rem;font-weight:700;color:var(--text3);text-transform:uppercase;">Status</th>
                <th style="padding:9px 14px;text-align:left;font-size:.72rem;font-weight:700;color:var(--text3);text-transform:uppercase;">Assigned To</th>
                <th style="padding:9px 14px;text-align:left;font-size:.72rem;font-weight:700;color:var(--text3);text-transform:uppercase;">Priority</th>
                <th style="padding:9px 14px;"></th>
              </tr></thead>
              <tbody>${tickets.map(t => `
                <tr style="border-top:1px solid var(--border);cursor:pointer;" onclick="openDetail('${t.id}')">
                  <td style="padding:10px 14px;"><span class="tid">${t.id}</span></td>
                  <td style="padding:10px 14px;font-size:.82rem;max-width:180px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${t.title}</td>
                  <td style="padding:10px 14px;"><span class="badge badge-${t.status}">${cap(t.status)}</span></td>
                  <td style="padding:10px 14px;font-size:.82rem;color:var(--accent);font-weight:600;">${t.assigned_to || 'IT Admin'}</td>
                  <td style="padding:10px 14px;"><span class="badge badge-${t.priority}">${cap(t.priority)}</span></td>
                  <td style="padding:10px 14px;"><button class="btn btn-secondary" style="padding:4px 10px;font-size:.72rem;" onclick="event.stopPropagation();openDetail('${t.id}')">👁 View</button></td>
                </tr>`).join('')}
              </tbody>
            </table>`}
      </div>`;
  } catch (err) { console.error(err); }
}

/* ── My Tasks (forwarded tickets) ─────────────────── */
async function loadMyTasks() {
  const container = document.getElementById('myTasksContainer');
  if (!container) return;
  container.innerHTML = '<div style="padding:40px;text-align:center;color:var(--text3);">Loading…</div>';

  const banner = document.getElementById('autoPendingBanner');
  if (banner) banner.style.display = 'flex';

  try {
    const tasks = await api.getMyTasks();

    if (tasks.length === 0) {
      container.innerHTML = `
        <div style="text-align:center;padding:60px 20px;">
          <div style="font-size:3rem;margin-bottom:12px;">📭</div>
          <div style="font-size:.95rem;font-weight:700;margin-bottom:6px;">No tasks assigned</div>
          <div style="font-size:.82rem;color:var(--text2);">When admin forwards a ticket to you, it will appear here.</div>
        </div>`;
      if (banner) banner.style.display = 'none';
      return;
    }

    container.innerHTML = tasks.map(t => {
      const forwardedAt = t.forwarded_at ? new Date(t.forwarded_at) : null;
      const now         = Date.now();
      const hoursLeft   = forwardedAt ? Math.max(0, 12 - (now - forwardedAt.getTime()) / 3600000) : null;
      const isOverdue   = hoursLeft !== null && hoursLeft <= 0;
      const isWarning   = hoursLeft !== null && hoursLeft <= 3 && hoursLeft > 0;
      const timerLabel  = hoursLeft === null ? '' :
        isOverdue ? '⚠️ Overdue — moved to pending' :
        isWarning ? '⚡ ' + hoursLeft.toFixed(1) + 'h left (urgent!)' :
        '⏱ ' + hoursLeft.toFixed(1) + 'h remaining';
      const timerColor  = isOverdue ? 'var(--danger)' : isWarning ? 'var(--warning)' : 'var(--text3)';
      const isCompleted = t.status === 'resolved';

      return `
      <div style="background:var(--surface);border:1px solid ${isOverdue?'rgba(255,79,107,.3)':isWarning?'rgba(255,184,79,.25)':'var(--border)'};border-radius:12px;margin-bottom:12px;overflow:hidden;transition:border-color .2s;">
        <div style="padding:16px 20px;display:flex;align-items:flex-start;gap:14px;">
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
              <span class="tid">${t.id}</span>
              <span class="badge badge-${t.status}">${cap(t.status)}</span>
              <span class="badge badge-${t.priority}">${cap(t.priority)}</span>
              ${t.department ? `<span class="badge" style="background:rgba(123,92,250,.1);color:var(--accent2);">${t.department}</span>` : ''}
            </div>
            <div style="font-size:.92rem;font-weight:700;margin-bottom:6px;line-height:1.4;">${escapeHtml(t.title)}</div>
            <div style="font-size:.78rem;color:var(--text2);line-height:1.5;margin-bottom:8px;">${escapeHtml((t.description||'').substring(0,140))}${(t.description||'').length>140?'…':''}</div>
            <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
              <span style="font-size:.72rem;color:var(--text3);">📅 Forwarded: ${forwardedAt ? forwardedAt.toLocaleDateString('en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}) : 'N/A'}</span>
              ${timerLabel ? `<span style="font-size:.72rem;font-weight:700;color:${timerColor};">${timerLabel}</span>` : ''}
            </div>
          </div>
          <div style="display:flex;flex-direction:column;gap:7px;flex-shrink:0;">
            <button class="btn btn-secondary" style="padding:6px 12px;font-size:.75rem;" onclick="openDetail('${t.id}')">👁 View & Reply</button>
            ${!isCompleted ? `
            <button class="btn" onclick="quickComplete('${t.id}',this)" style="background:linear-gradient(135deg,#4fdd8a,#00d4aa);color:#0a0c12;font-weight:800;padding:6px 12px;font-size:.75rem;">
              ✅ Mark Complete
            </button>` : `<div style="font-size:.75rem;color:var(--success);font-weight:700;text-align:center;padding:4px 0;">✓ Done</div>`}
          </div>
        </div>
        ${isOverdue ? `<div style="padding:8px 20px;background:rgba(255,79,107,.08);border-top:1px solid rgba(255,79,107,.15);font-size:.75rem;color:var(--danger);font-weight:600;">⚠️ This ticket exceeded 12h — auto-moved to Pending. Please complete it immediately.</div>` :
          isWarning ? `<div style="padding:8px 20px;background:rgba(255,184,79,.06);border-top:1px solid rgba(255,184,79,.12);font-size:.75rem;color:var(--warning);font-weight:600;">⚡ Deadline approaching — complete this ticket soon to avoid auto-pending.</div>` : ''}
      </div>`;
    }).join('');
  } catch (err) {
    container.innerHTML = `<div style="color:var(--danger);padding:20px;">Error: ${err.message}</div>`;
  }
}

async function quickComplete(ticketId, btn) {
  if (!confirm('Mark ticket ' + ticketId + ' as complete? Admin will be notified for review.')) return;
  if (btn) { btn.textContent = 'Completing…'; btn.disabled = true; }
  try {
    await api.completeTicket(ticketId);
    showToast('✅ ' + ticketId + ' marked complete — admin notified!', 'success');
    loadMyTasks();
    refreshMyTaskCount();
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
    if (btn) { btn.textContent = '✅ Mark Complete'; btn.disabled = false; }
  }
}

/* ── Tickets Table ─────────────────────────────────── */
async function loadTickets() {
  const status   = document.getElementById('filterStatus')?.value   || '';
  const priority = document.getElementById('filterPriority')?.value || '';
  const category = document.getElementById('filterCategory')?.value || '';
  const params   = {};
  if (status)   params.status   = status;
  if (priority) params.priority = priority;
  if (category) params.category = category;

  const tbody = document.getElementById('ticketTbody');
  if (!tbody) return;
  tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--text3);">Loading…</td></tr>`;

  try {
    const list = await api.getTickets(params);
    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:32px;color:var(--text3);">No tickets found.</td></tr>`;
      document.getElementById('paginLabel').textContent = '0 results';
      return;
    }
    tbody.innerHTML = list.map(t => {
      const initials = getInitials(t.assigned_to || 'IT');
      return `
      <tr onclick="openDetail('${t.id}')">
        <td><span class="tid">${t.id}</span></td>
        <td><span class="t-title">${t.title}</span></td>
        <td><span class="badge badge-${t.status}">${cap(t.status)}</span></td>
        <td><span class="badge badge-${t.priority}">${cap(t.priority)}</span></td>
        <td><span style="font-size:.78rem;color:var(--text2);">${t.category}</span></td>
        <td>
          <div class="agent-cell">
            <div class="sm-av" style="background:${t.agent_color}25;color:${t.agent_color};">${initials}</div>
            <span>${t.assigned_to || 'IT Admin'}</span>
          </div>
        </td>
        <td><span class="t-date">${formatDate(t.ticket_date || t.created_at)}</span></td>
        <td>
          <div style="display:flex;gap:5px;" onclick="event.stopPropagation()">
            <button class="btn btn-secondary" style="padding:4px 9px;font-size:.72rem;" onclick="openDetail('${t.id}')">View</button>
            <button class="btn btn-danger"    style="padding:4px 9px;font-size:.72rem;" onclick="deleteTicket('${t.id}')">Del</button>
          </div>
        </td>
      </tr>`;
    }).join('');
    document.getElementById('paginLabel').textContent = `Showing ${list.length} ticket${list.length !== 1 ? 's' : ''}`;
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--accent2);">Error: ${err.message}</td></tr>`;
  }
}

async function deleteTicket(id) {
  if (!confirm(`Delete ticket ${id}? This cannot be undone.`)) return;
  try {
    await api.deleteTicket(id);
    showToast(`🗑 Ticket ${id} deleted`, 'info');
    loadTickets();
  } catch (err) { showToast('Error: ' + err.message, 'error'); }
}

/* ── Create Ticket ─────────────────────────────────── */
/* ── Attachment state ──────────────────────────────── */
let attachedFiles = [];

async function initCreate() {
  document.getElementById('ctSubject').value     = '';
  document.getElementById('ctDesc').value        = '';
  document.getElementById('ctCategory').value    = '';
  document.getElementById('ctDepartment').value  = '';
  if (document.getElementById('ctFiles')) document.getElementById('ctFiles').value = '';
  attachedFiles = [];
  renderAttachments();
  document.querySelectorAll('.pp').forEach(p => p.classList.remove('sel'));
  document.querySelector('.pp[data-p=medium]')?.classList.add('sel');
  const dz = document.getElementById('dropZone');
  if (dz) { dz.style.borderColor = ''; dz.style.background = ''; }

  // Show today's date
  const today = new Date();
  const dateStr = today.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const el = document.getElementById('ctDateDisplay');
  if (el) el.textContent = dateStr;
  const pvDate = document.getElementById('pvDate');
  if (pvDate) pvDate.textContent = dateStr;

  // Show submitter
  const sub = document.getElementById('ctSubmitter');
  if (sub) sub.textContent = currentUser?.name || '—';
  const pvReq = document.getElementById('pvRequester');
  if (pvReq) pvReq.textContent = currentUser?.name || '—';

  // Fetch next ticket number from API
  const noEl   = document.getElementById('ctTicketNo');
  const pvNoEl = document.getElementById('pvTicketNo');
  if (noEl) noEl.textContent = 'Fetching...';
  try {
    const res = await api.getNextTicketNo();
    const no  = res.next || 'TKT-????';
    if (noEl)   noEl.textContent   = no;
    if (pvNoEl) pvNoEl.textContent = no;
  } catch (e) {
    if (noEl)   noEl.textContent   = 'TKT-????';
    if (pvNoEl) pvNoEl.textContent = 'TKT-????';
  }

  updatePreview();
}

function updatePreview() {
  const subject  = document.getElementById('ctSubject')?.value.trim()    || '';
  const category = document.getElementById('ctCategory')?.value           || '';
  const dept     = document.getElementById('ctDepartment')?.value         || '';
  const desc     = document.getElementById('ctDesc')?.value.trim()        || '';
  const priority = document.querySelector('.pp.sel')?.dataset.p           || 'medium';

  const priorityLabels = { critical: '&#128308; Critical', high: '&#128992; High', medium: '&#128309; Medium', low: '&#128994; Low' };
  const priorityClass  = { critical: 'badge-critical', high: 'badge-high', medium: 'badge-medium', low: 'badge-low' };

  // Subject
  const pvSubj = document.getElementById('pvSubject');
  if (pvSubj) {
    pvSubj.textContent = subject || 'Your ticket subject will appear here...';
    pvSubj.style.color = subject ? 'var(--text)' : 'var(--text3)';
  }

  // Description
  const pvDesc = document.getElementById('pvDesc');
  if (pvDesc) {
    pvDesc.textContent = desc || 'Your description will appear here...';
    pvDesc.style.color = desc ? 'var(--text2)' : 'var(--text3)';
  }

  // Badges
  const pvBadges = document.getElementById('pvBadges');
  if (pvBadges) {
    pvBadges.innerHTML =
      '<span class="badge ' + priorityClass[priority] + '">' + (priorityLabels[priority] || priority) + '</span>' +
      (category ? '<span class="badge" style="background:rgba(0,212,170,.1);color:var(--accent3);">&#127991; ' + category + '</span>' : '') +
      (dept     ? '<span class="badge" style="background:rgba(123,92,250,.12);color:var(--accent2);">&#127970; ' + dept + '</span>'     : '');
  }

  // Dept
  const pvDept = document.getElementById('pvDept');
  if (pvDept) pvDept.textContent = dept || '—';

  // Attachments preview
  const pvAttachWrap = document.getElementById('pvAttachWrap');
  const pvAttachList = document.getElementById('pvAttachList');
  if (pvAttachWrap && pvAttachList) {
    if (attachedFiles.length > 0) {
      pvAttachWrap.style.display = 'block';
      pvAttachList.innerHTML = attachedFiles.map(f => {
        const size = f.size > 1024*1024 ? (f.size/(1024*1024)).toFixed(1)+' MB' : (f.size/1024).toFixed(0)+' KB';
        return '<div style="display:flex;align-items:center;gap:7px;font-size:.75rem;padding:5px 8px;background:var(--surface2);border-radius:6px;">' +
               '<span>&#128206;</span><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escapeHtml(f.name) + '</span>' +
               '<span style="color:var(--text3);">' + size + '</span></div>';
      }).join('');
    } else {
      pvAttachWrap.style.display = 'none';
    }
  }

  // Completeness bar
  const fields   = [subject, category, desc];
  const labels   = ['Subject', 'Category', 'Description'];
  const filled   = fields.filter(Boolean).length;
  const pct      = Math.round((filled / fields.length) * 100);
  const missing  = labels.filter((l, i) => !fields[i]);

  const pvProg  = document.getElementById('pvProgress');
  const pvPct   = document.getElementById('pvPctLabel');
  const pvMiss  = document.getElementById('pvMissing');

  if (pvProg) {
    pvProg.style.width = pct + '%';
    pvProg.style.background = pct === 100
      ? 'linear-gradient(90deg,var(--success),var(--accent3))'
      : 'linear-gradient(90deg,var(--accent),var(--accent2))';
  }
  if (pvPct) {
    pvPct.textContent = pct + '%';
    pvPct.style.color = pct === 100 ? 'var(--success)' : 'var(--text2)';
  }
  if (pvMiss) {
    pvMiss.textContent = missing.length > 0 ? 'Missing: ' + missing.join(', ') : '';
  }
}

function pickPriority(el) {
  document.querySelectorAll('.pp').forEach(p => p.classList.remove('sel'));
  el.classList.add('sel');
}

function handleFileSelect(fileList) {
  addFiles(fileList);
}

function handleFileDrop(event) {
  event.preventDefault();
  const dz = document.getElementById('dropZone');
  if (dz) { dz.style.borderColor = ''; dz.style.background = ''; }
  addFiles(event.dataTransfer.files);
}

function addFiles(fileList) {
  const MAX = 10 * 1024 * 1024; // 10 MB
  Array.from(fileList).forEach(file => {
    if (file.size > MAX) { showToast('File too large: ' + file.name + ' (max 10MB)', 'error'); return; }
    if (attachedFiles.find(f => f.name === file.name && f.size === file.size)) return; // dedupe
    attachedFiles.push(file);
  });
  renderAttachments();
}

function removeFile(index) {
  attachedFiles.splice(index, 1);
  renderAttachments();
}

function renderAttachments() {
  const list  = document.getElementById('attachmentList');
  const count = document.getElementById('attachCount');
  if (!list) return;

  const iconMap = {
    png:'🖼', jpg:'🖼', jpeg:'🖼', gif:'🖼',
    pdf:'📄', doc:'📝', docx:'📝',
    zip:'📦', xlsx:'📊', csv:'📊',
    txt:'📃', log:'📃', mp4:'🎥',
  };

  if (attachedFiles.length === 0) {
    list.innerHTML = '';
    if (count) count.textContent = '';
    return;
  }

  list.innerHTML = attachedFiles.map((f, i) => {
    const ext  = f.name.split('.').pop().toLowerCase();
    const icon = iconMap[ext] || '📎';
    const size = f.size > 1024*1024
      ? (f.size / (1024*1024)).toFixed(1) + ' MB'
      : (f.size / 1024).toFixed(0) + ' KB';
    return `
      <div style="display:flex;align-items:center;gap:10px;padding:10px 14px;background:var(--surface2);border:1px solid var(--border);border-radius:9px;animation:fadeIn .2s ease;">
        <span style="font-size:1.2rem;">${icon}</span>
        <div style="flex:1;min-width:0;">
          <div style="font-size:.82rem;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(f.name)}</div>
          <div style="font-size:.72rem;color:var(--text3);">${size}</div>
        </div>
        <button onclick="removeFile(${i})" style="background:rgba(255,79,107,.12);border:none;color:var(--danger);border-radius:6px;width:26px;height:26px;cursor:pointer;font-size:.9rem;display:flex;align-items:center;justify-content:center;">✕</button>
      </div>`;
  }).join('');

  if (count) count.textContent = attachedFiles.length + ' file' + (attachedFiles.length !== 1 ? 's' : '') + ' attached';
  // Refresh preview attachments list
  if (typeof updatePreview === 'function') updatePreview();
}

async function submitTicket() {
  const title       = document.getElementById('ctSubject')?.value.trim();
  const category    = document.getElementById('ctCategory')?.value;
  const description = document.getElementById('ctDesc')?.value.trim();
  const department  = document.getElementById('ctDepartment')?.value || '';
  const priority    = document.querySelector('.pp.sel')?.dataset.p || 'medium';

  if (!title)       { showToast('Please enter a subject', 'error'); return; }
  if (!category)    { showToast('Please select a category', 'error'); return; }
  if (!description) { showToast('Please enter a description', 'error'); return; }

  const btn = document.querySelector('#page-create .btn-primary');
  if (btn) { btn.textContent = 'Submitting...'; btn.disabled = true; }

  try {
    const data = await api.createTicket({ title, description, category, priority, department });

    // If files attached, send them as FormData (multipart)
    if (attachedFiles.length > 0) {
      const fd = new FormData();
      attachedFiles.forEach(f => fd.append('files', f));
      const token = getToken();
      await fetch('/api/tickets/' + data.id + '/attachments', {
        method: 'POST',
        headers: token ? { 'Authorization': 'Bearer ' + token } : {},
        body: fd,
      }).catch(() => {}); // Non-fatal if attachments fail
    }

    showToast(data.id + ' submitted successfully!', 'success');
    attachedFiles = [];
    setTimeout(() => {
      if (currentUser?.role === 'Admin') go('tickets');
      else go('dashboard');
    }, 700);
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  } finally {
    if (btn) { btn.textContent = 'Submit Ticket'; btn.disabled = false; }
  }
}

/* ── Ticket Detail ─────────────────────────────────── */
async function openDetail(id) {
  currentDetail = id;
  const isAdmin = currentUser?.role === 'Admin';

  // Show detail page immediately with loading state
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById('page-detail').classList.add('active');
  document.getElementById('pageTitle').textContent = 'Ticket Detail';
  document.getElementById('detailSubject').textContent = 'Loading…';
  document.getElementById('commentsList').innerHTML = '<div style="padding:20px;text-align:center;color:var(--text3);">Loading conversation…</div>';

  try {
    const [ticket, messages] = await Promise.all([
      api.getTicket(id),
      api.getMessages(id),
    ]);

    // Populate header
    document.getElementById('detailId').textContent      = ticket.id;
    document.getElementById('detailIdMeta').textContent  = ticket.id;
    document.getElementById('detailSubject').textContent = ticket.title;
    document.getElementById('detailDesc').textContent    = ticket.description || '';
    document.getElementById('detailRequester').textContent = ticket.requester || '—';
    document.getElementById('detailCategory').textContent  = ticket.category || '—';
    document.getElementById('detailDate').textContent      = formatDate(ticket.created_at);
    document.getElementById('detailPriorityBadge').innerHTML = `<span class="badge badge-${ticket.priority}">${cap(ticket.priority)}</span>`;
    document.getElementById('detailBadges').innerHTML =
      `<span class="badge badge-${ticket.status}">${cap(ticket.status)}</span>
       <span class="badge badge-${ticket.priority}">${cap(ticket.priority)}</span>
       <span class="badge" style="background:rgba(0,212,170,.1);color:var(--accent3);">🏷 ${ticket.category}</span>`;

    // Assigned user card
    const agentName  = ticket.assigned_to || 'IT Admin';
    const agentEmail = ticket.assigned_email || 'itadmin@ktmj.org';
    const agentRole  = ticket.assigned_role === 'Admin' ? 'Administrator' : 'User';
    document.getElementById('assignedUserAv').textContent    = getInitials(agentName);
    document.getElementById('assignedUserName').textContent  = agentName;
    document.getElementById('assignedUserRole').textContent  = agentRole;
    document.getElementById('assignedUserEmail').textContent = agentEmail;

    // Show/hide admin controls
    document.getElementById('detailAdminActions').style.display = isAdmin ? 'flex' : 'none';
    document.getElementById('adminStatusCard').style.display    = isAdmin ? ''     : 'none';
    document.getElementById('userStatusCard').style.display     = isAdmin ? 'none' : '';
    document.getElementById('adminForwardCard').style.display   = isAdmin ? ''     : 'none';

    // Show complete button if this ticket is assigned to the current user and not yet resolved
    const completeBar = document.getElementById('completeTaskBar');
    if (completeBar) {
      const isAssignedToMe = ticket.assigned_to_id === currentUser?.id;
      const isNotDone      = !['resolved','closed'].includes(ticket.status);
      completeBar.style.display = (!isAdmin && isAssignedToMe && isNotDone) ? 'block' : 'none';
    }

    const backBtn = document.getElementById('detailBackBtn');
    backBtn.onclick = () => isAdmin ? go('tickets') : go('dashboard');

    if (isAdmin) {
      // Status opts
      document.querySelectorAll('.sopt').forEach(s => {
        s.classList.remove('active');
        if (s.classList.contains(ticket.status)) s.classList.add('active');
      });
      // Forward dropdown
      const sel = document.getElementById('assignAgent');
      try {
        const users = await api.getUsers();
        const opts  = [];
        if (agentName !== 'IT Admin') opts.push(`<option value="IT Admin" data-id="">IT Admin</option>`);
        users.filter(u => u.status === 'Active' && u.name !== agentName).forEach(u => {
          opts.push(`<option value="${u.name}" data-id="${u.id}">${u.name} (${u.role})</option>`);
        });
        sel.innerHTML = opts.length ? opts.join('') : '<option value="">No other users</option>';
      } catch (e) { sel.innerHTML = '<option value="IT Admin">IT Admin</option>'; }
    } else {
      const statusColors = {open:'var(--accent)',pending:'var(--warning)',resolved:'var(--accent3)',closed:'var(--success)'};
      const statusIcons  = {open:'🔵',pending:'🟡',resolved:'🟢',closed:'✅'};
      document.getElementById('userStatusDisplay').innerHTML =
        `<span style="color:${statusColors[ticket.status]||'var(--text)'};">${statusIcons[ticket.status]||''} ${cap(ticket.status)}</span>`;
    }

    // Conversation
    renderMessages(messages);

  } catch (err) {
    showToast('Error loading ticket: ' + err.message, 'error');
    document.getElementById('detailSubject').textContent = 'Error loading ticket';
  }
}

function renderMessages(messages) {
  const list = document.getElementById('commentsList');
  const count = document.getElementById('commentCount');
  if (!list) return;

  if (messages.length === 0) {
    list.innerHTML = '<div style="padding:24px;text-align:center;color:var(--text3);font-size:.82rem;">No messages yet. Start the conversation below.</div>';
  } else {
    list.innerHTML = messages.map(m => `
      <div class="comment">
        <div class="avatar" style="background:${m.role==='Admin'?'linear-gradient(135deg,#7b5cfa,#4f7cff)':'linear-gradient(135deg,#4f7cff,#00d4aa)'};">${getInitials(m.author)}</div>
        <div class="comment-body">
          <div class="comment-hdr">
            <span class="comment-author">${m.author}</span>
            <span class="comment-role">${m.role}</span>
            <span class="comment-time">${timeAgo(m.sent_at)}</span>
          </div>
          <div class="comment-text">${escapeHtml(m.message)}</div>
        </div>
      </div>`).join('');
  }
  if (count) count.textContent = `${messages.length} message${messages.length !== 1 ? 's' : ''}`;
  setTimeout(() => { list.scrollTop = list.scrollHeight; }, 50);
}

async function sendReply() {
  const input = document.getElementById('replyInput');
  const text  = input?.value.trim();
  if (!text)         { showToast('⚠️ Type a message first','error'); return; }
  if (!currentDetail){ showToast('No ticket selected','error'); return; }

  const btn = document.querySelector('.reply-bar .btn-primary');
  if (btn) { btn.textContent = 'Sending…'; btn.disabled = true; }

  try {
    await api.sendMessage(currentDetail, text);
    input.value = '';
    // Reload messages
    const messages = await api.getMessages(currentDetail);
    renderMessages(messages);
    showToast('💬 Reply sent!', 'success');
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  } finally {
    if (btn) { btn.textContent = 'Send ↑'; btn.disabled = false; }
  }
}

async function setStatus(el, status) {
  document.querySelectorAll('.sopt').forEach(s => s.classList.remove('active'));
  el.classList.add('active');
  try {
    await api.updateStatus(currentDetail, status);
    showToast(`✅ Status updated to ${cap(status)}`, 'success');
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  }
}

async function reassignAgent() {
  const sel = document.getElementById('assignAgent');
  const newAgent = sel?.value;
  if (!newAgent) { showToast('⚠️ Select a user','error'); return; }
  const option    = sel.options[sel.selectedIndex];
  const assignToId = option?.dataset?.id || null;

  try {
    await api.assignTicket(currentDetail, { assignTo: newAgent, assignToId: assignToId || undefined });
    // Refresh detail
    const ticket = await api.getTicket(currentDetail);
    document.getElementById('assignedUserAv').textContent    = getInitials(newAgent);
    document.getElementById('assignedUserName').textContent  = newAgent;
    document.getElementById('assignedUserEmail').textContent = ticket.assigned_email || '';
    showToast(`↪ Ticket forwarded to ${newAgent}`, 'success');
    // Refresh forward dropdown
    openDetail(currentDetail);
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  }
}

async function markTicketComplete() {
  if (!currentDetail) return;
  if (!confirm('Mark this ticket as complete? Admin will be notified for review.')) return;
  const btn = document.querySelector('#completeTaskBar button');
  if (btn) { btn.textContent = 'Completing…'; btn.disabled = true; }
  try {
    await api.completeTicket(currentDetail);
    showToast('✅ Ticket marked complete — admin notified!', 'success');
    // Refresh the detail view to show resolved status
    await openDetail(currentDetail);
    // Refresh task count badge
    refreshMyTaskCount();
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
    if (btn) { btn.textContent = '✅ Mark as Complete — Notify Admin'; btn.disabled = false; }
  }
}

async function deleteCurrentTicket() {
  if (!confirm(`Delete ticket ${currentDetail}? This cannot be undone.`)) return;
  try {
    await api.deleteTicket(currentDetail);
    showToast(`🗑 Ticket ${currentDetail} deleted`, 'info');
    go('tickets');
  } catch (err) { showToast('Error: ' + err.message, 'error'); }
}

/* ── Kanban ────────────────────────────────────────── */
let dragId = null, dragFrom = null;
const COLS = [
  { key:'open',       label:'🔵 Open',        cls:'open' },
  { key:'pending',    label:'🟡 Pending',      cls:'pending' },
  { key:'resolved',   label:'🟢 Resolved',     cls:'resolved' },
  { key:'closed',     label:'✅ Closed',       cls:'closed' },
];

async function loadKanban() {
  const board = document.getElementById('kanbanBoard');
  if (!board) return;
  board.innerHTML = '<div style="padding:24px;color:var(--text3);">Loading…</div>';
  try {
    const tickets = await api.getTickets();
    const grouped = { open:[], pending:[], resolved:[], closed:[] };
    tickets.forEach(t => { if (grouped[t.status]) grouped[t.status].push(t); });

    board.innerHTML = COLS.map(col => `
      <div class="k-col" ondragover="event.preventDefault();this.classList.add('drag-over')"
           ondragleave="this.classList.remove('drag-over')"
           ondrop="dropKanban(event,'${col.key}')">
        <div class="k-col-hdr">
          <span class="k-col-title">${col.label}</span>
          <span class="k-col-count">${grouped[col.key].length}</span>
        </div>
        <div class="k-cards" id="kcol-${col.key}">
          ${grouped[col.key].map(t => `
            <div class="k-card" draggable="true"
                 ondragstart="dragId='${t.id}';dragFrom='${col.key}';this.style.opacity='.4'"
                 ondragend="this.style.opacity='1'"
                 onclick="openDetail('${t.id}')">
              <div class="k-card-id" style="display:flex;align-items:center;justify-content:space-between;">
                <span>${t.id}</span>
                ${t.forwarded_at && col.key==='open' ? `<span style="font-size:.6rem;color:${(Date.now()-new Date(t.forwarded_at).getTime())/3600000>=12?'var(--danger)':(Date.now()-new Date(t.forwarded_at).getTime())/3600000>=9?'var(--warning)':'var(--text3)'};">⏱ ${Math.max(0,12-((Date.now()-new Date(t.forwarded_at).getTime())/3600000)).toFixed(0)}h left</span>` : ''}
              </div>
              <div class="k-card-title">${t.title}</div>
              <div class="k-card-footer">
                <span class="badge badge-${t.priority}" style="font-size:.65rem;">${cap(t.priority)}</span>
                <div style="display:flex;align-items:center;gap:5px;">
                  ${t.completed_at ? '<span style="font-size:.65rem;color:var(--success);">✓ Done</span>' : ''}
                  <div class="sm-av" style="width:22px;height:22px;border-radius:50%;background:${t.agent_color}25;color:${t.agent_color};font-size:.6rem;font-weight:700;display:flex;align-items:center;justify-content:center;">${getInitials(t.assigned_to||'IA')}</div>
                </div>
              </div>
            </div>`).join('')}
        </div>
      </div>`).join('');
  } catch (err) { board.innerHTML = `<div style="color:var(--accent2);padding:24px;">Error: ${err.message}</div>`; }
}

async function dropKanban(e, toStatus) {
  e.preventDefault();
  document.querySelectorAll('.k-col').forEach(c => c.classList.remove('drag-over'));
  if (!dragId || dragFrom === toStatus) { dragId = null; dragFrom = null; return; }
  try {
    await api.updateStatus(dragId, toStatus);
    showToast(`📋 Moved to ${cap(toStatus)}`, 'success');
    loadKanban();
  } catch (err) { showToast('Error: ' + err.message, 'error'); }
  dragId = null; dragFrom = null;
}

/* ── Users ─────────────────────────────────────────── */
let editingUserId = null, deletingUserId = null;

async function loadUsers() {
  try {
    const users = await api.getUsers();
    // Stats
    const statEl = document.getElementById('userStatCards');
    if (statEl) {
      const admins = users.filter(u => u.role === 'Admin').length;
      const usrs   = users.filter(u => u.role === 'User').length;
      const active = users.filter(u => u.status === 'Active').length;
      statEl.innerHTML = `
        <div class="ustat-mini"><div class="val" style="color:var(--accent);">${users.length}</div><div class="key">Total Users</div></div>
        <div class="ustat-mini"><div class="val" style="color:var(--accent2);">${admins}</div><div class="key">Admins</div></div>
        <div class="ustat-mini"><div class="val" style="color:var(--accent3);">${usrs}</div><div class="key">Users</div></div>
        <div class="ustat-mini"><div class="val" style="color:var(--success);">${active}</div><div class="key">Active</div></div>`;
    }
    // Filter
    const roleFilter   = document.getElementById('filterRole')?.value   || '';
    const searchFilter = document.getElementById('searchUser')?.value.toLowerCase() || '';
    const list = users.filter(u => {
      if (roleFilter   && u.role !== roleFilter) return false;
      if (searchFilter && !u.name.toLowerCase().includes(searchFilter) && !u.email.toLowerCase().includes(searchFilter)) return false;
      return true;
    });
    // Table
    const tbody = document.getElementById('usersTbody');
    if (!tbody) return;
    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:32px;color:var(--text3);">${users.length === 0 ? 'No users yet. Click ➕ Add User.' : 'No users match.'}</td></tr>`;
      return;
    }
    const ROLE_COLORS = {
      Admin: 'linear-gradient(135deg,#7b5cfa,#4f7cff)',
      User:  'linear-gradient(135deg,#4fdd8a,#4f7cff)',
    };
    tbody.innerHTML = list.map(u => {
      const ini       = getInitials(u.name);
      const color     = ROLE_COLORS[u.role] || ROLE_COLORS.User;
      const roleClass = u.role === 'Admin' ? 'role-admin' : 'role-user';
      const statusHtml = u.status === 'Active'
        ? '<span class="status-active">● Active</span>'
        : '<span class="status-inactive">○ Inactive</span>';
      return `
      <tr>
        <td>
          <div style="display:flex;align-items:center;gap:10px;">
            <div class="sm-av" style="width:32px;height:32px;border-radius:50%;background:${color};color:#fff;font-size:.75rem;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${ini}</div>
            <div>
              <div style="font-weight:600;font-size:.85rem;">${u.name}</div>
              ${u.department ? `<div style="font-size:.72rem;color:var(--text3);">${u.department}</div>` : ''}
            </div>
          </div>
        </td>
        <td><span style="font-size:.8rem;color:var(--text2);">${u.email}</span></td>
        <td><span class="role-badge ${roleClass}">${u.role}</span></td>
        <td>${statusHtml}</td>
        <td><span style="font-family:'Outfit',sans-serif;font-weight:700;color:var(--accent);">${u.tickets_count || 0}</span></td>
        <td><span style="font-family:'Outfit',sans-serif;font-weight:700;color:var(--success);">${u.resolved_count || 0}</span></td>
        <td><span class="t-date">${formatDate(u.created_at)}</span></td>
        <td>
          <div style="display:flex;gap:6px;">
            <button class="btn btn-secondary" style="padding:4px 10px;font-size:.72rem;" onclick="openUserModal(${u.id})">✏️ Edit</button>
            <button class="btn btn-danger"    style="padding:4px 10px;font-size:.72rem;" onclick="openDeleteModal(${u.id},'${escapeHtml(u.name)}','${u.email}')"${u.email==='itadmin@ktmj.org'?' disabled title="Cannot delete super admin"':''}>🗑</button>
          </div>
        </td>
      </tr>`;
    }).join('');
    document.getElementById('usersLabel').textContent = `${list.length} of ${users.length} user${users.length !== 1 ? 's' : ''}`;
  } catch (err) {
    showToast('Error loading users: ' + err.message, 'error');
  }
}

function openUserModal(id) {
  editingUserId = id || null;
  const modal = document.getElementById('userModal');
  document.getElementById('modalTitle').textContent     = id ? '✏️ Edit User' : '➕ Add New User';
  document.getElementById('mFirstName').value           = '';
  document.getElementById('mEmail').value               = '';
  document.getElementById('mRole').value                = 'User';
  document.getElementById('mStatus').value              = 'Active';
  document.getElementById('mPassword').value            = '';
  document.getElementById('mDept').value                = '';
  document.getElementById('mPassword').placeholder      = id ? 'Leave blank to keep current' : 'Min. 6 characters';

  if (id) {
    api.getUser(id).then(u => {
      document.getElementById('mFirstName').value = u.name       || '';
      document.getElementById('mEmail').value     = u.email      || '';
      document.getElementById('mRole').value      = u.role       || 'User';
      document.getElementById('mStatus').value    = u.status     || 'Active';
      document.getElementById('mDept').value      = u.department || '';
    }).catch(err => showToast('Error: ' + err.message, 'error'));
  }
  modal.classList.add('modal-show');
}

function closeUserModal() {
  document.getElementById('userModal').classList.remove('modal-show');
  document.getElementById('mPassword').value       = '';
  document.getElementById('mPassword').type        = 'password';
  document.getElementById('mPassword').placeholder = 'Min. 6 characters';
  document.getElementById('pwdToggleIcon').textContent = '👁';
  editingUserId = null;
}

async function saveUser() {
  const name       = document.getElementById('mFirstName').value.trim();
  const email      = document.getElementById('mEmail').value.trim().toLowerCase();
  const role       = document.getElementById('mRole').value;
  const status     = document.getElementById('mStatus').value;
  const password   = document.getElementById('mPassword').value.trim();
  const department = document.getElementById('mDept').value.trim();

  if (!name)  { showToast('⚠️ Enter a name','error'); return; }
  if (!email || !email.includes('@')) { showToast('⚠️ Enter a valid email','error'); return; }
  if (!editingUserId && !password) { showToast('⚠️ Password required for new user','error'); return; }
  if (password && password.length < 6) { showToast('⚠️ Password must be at least 6 characters','error'); return; }

  const btn = document.getElementById('saveUserBtn');
  if (btn) { btn.textContent = 'Saving…'; btn.disabled = true; }

  const data = { name, email, role, status, department };
  if (password) data.password = password;

  try {
    if (editingUserId) {
      await api.updateUser(editingUserId, data);
      showToast(`✅ User "${name}" updated`, 'success');
    } else {
      await api.createUser(data);
      showToast(`✅ User "${name}" created`, 'success');
    }
    closeUserModal();
    loadUsers();
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  } finally {
    if (btn) { btn.textContent = 'Save User'; btn.disabled = false; }
  }
}

function openDeleteModal(id, name, email) {
  deletingUserId = id;
  document.getElementById('deleteModalMsg').textContent = `Delete "${name}" (${email})? This cannot be undone.`;
  document.getElementById('deleteModal').classList.add('modal-show');
}
function closeDeleteModal() {
  document.getElementById('deleteModal').classList.remove('modal-show');
  deletingUserId = null;
}

async function confirmDelete() {
  if (!deletingUserId) return;
  try {
    await api.deleteUser(deletingUserId);
    showToast('🗑 User deleted', 'info');
    closeDeleteModal();
    loadUsers();
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
    closeDeleteModal();
  }
}

function togglePwd() {
  const inp = document.getElementById('mPassword');
  const ico = document.getElementById('pwdToggleIcon');
  inp.type = inp.type === 'password' ? 'text' : 'password';
  ico.textContent = inp.type === 'password' ? '👁' : '🙈';
}

/* ── Search ─────────────────────────────────────────── */
async function handleSearch(val) {
  if (!val.trim() || currentUser?.role !== 'Admin') return;
  go('tickets');
  await loadTickets();
  const lower = val.toLowerCase();
  document.querySelectorAll('#ticketTbody tr').forEach(r => {
    r.style.display = r.textContent.toLowerCase().includes(lower) ? '' : 'none';
  });
}

/* ── Helpers ────────────────────────────────────────── */
function cap(s)          { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; }
function getInitials(n)  { return (n||'').trim().split(' ').map(x=>x[0]).join('').toUpperCase().slice(0,2) || '?'; }
function escapeHtml(s)   { return (s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function formatDate(d)   { if (!d) return '—'; try { return new Date(d).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}); } catch { return d; } }
function timeAgo(d) {
  if (!d) return '';
  const diff = (Date.now() - new Date(d).getTime()) / 1000;
  if (diff < 60)   return 'Just now';
  if (diff < 3600) return Math.floor(diff/60) + 'm ago';
  if (diff < 86400)return Math.floor(diff/3600) + 'h ago';
  return Math.floor(diff/86400) + 'd ago';
}

/* ── SSE + Notifications ─────────────────────────── */
function startSSE() {
  if (sseSource) sseSource.close();
  const token = getToken();
  if (!token) return;
  sseSource = new EventSource('/api/notifications/stream?token=' + encodeURIComponent(token));

  sseSource.onmessage = (e) => {
    try {
      const data = JSON.parse(e.data);
      if (data.type === 'connected')      return; // silent
      if (data.type === 'unread_count')   return updateNotifBadge(data.count);
      if (data.type === 'notification')   return handleIncomingNotif(data);
    } catch(err) { /* ignore parse errors */ }
  };

  let reconnectDelay = 3000;
  sseSource.onerror = (e) => {
    sseSource.close();
    sseSource = null;
    if (!currentUser) return; // logged out, stop
    // Exponential backoff: 3s, 6s, 12s... max 30s
    setTimeout(() => {
      if (currentUser) { startSSE(); }
    }, reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 2, 30000);
  };
}

function handleIncomingNotif(notif) {
  // 1. Show animated toast popup
  showNotifToast(notif);

  // 2. Update unread badge with shake
  const badge = document.getElementById('notifBadge');
  if (badge) {
    const cur = parseInt(badge.textContent) || 0;
    const next = cur + 1;
    badge.textContent   = next > 99 ? '99+' : String(next);
    badge.style.display = 'flex';
    // Shake the bell icon too
    const bell = document.getElementById('bellBtn');
    if (bell) {
      bell.style.animation = 'none';
      void bell.offsetHeight;
      bell.style.animation = 'bellShake .5s ease';
    }
  }

  // 3. If panel is open, prepend the new notification
  if (notifOpen) loadNotifPanel();

  // 4. If it's a task assignment, refresh My Tasks count
  if (notif.type === 'assigned') refreshMyTaskCount();
}

function updateNotifBadge(count) {
  const badge = document.getElementById('notifBadge');
  if (!badge) return;
  const n = Number(count) || 0;
  if (n > 0) {
    badge.textContent    = n > 99 ? '99+' : String(n);
    badge.style.display  = 'flex';
  } else {
    badge.style.display  = 'none';
  }
  const label = document.getElementById('notifUnreadLabel');
  if (label) label.textContent = n > 0 ? n + ' unread' : 'All caught up';
}

function showNotifToast(notif) {
  // Create floating toast card
  const icons = { message: '💬', assigned: '📌', completed: '✅', info: 'ℹ️' };
  const colors = { message: 'var(--accent)', assigned: 'var(--warning)', completed: 'var(--success)', info: 'var(--text2)' };
  const icon  = icons[notif.type]  || '🔔';
  const color = colors[notif.type] || 'var(--accent)';

  // Stack toasts above each other
  const existingToasts = document.querySelectorAll('.notif-toast-pop');
  const stackOffset = existingToasts.length * 80;

  const div = document.createElement('div');
  div.className = 'notif-toast-pop';
  div.style.cssText = `position:fixed;bottom:${24 + stackOffset}px;right:24px;z-index:10000;
    background:var(--surface);border:1px solid var(--border);
    border-left:3px solid ${color};
    border-radius:12px;padding:13px 16px;width:320px;
    box-shadow:0 16px 48px rgba(0,0,0,.55);
    transform:translateX(380px);opacity:0;
    transition:transform .35s cubic-bezier(.175,.885,.32,1.275), opacity .35s ease;
    cursor:pointer;`;

  div.innerHTML = `
    <div style="display:flex;align-items:flex-start;gap:10px;">
      <span style="font-size:1.2rem;flex-shrink:0;">${icon}</span>
      <div style="flex:1;min-width:0;">
        <div style="font-family:'Outfit',sans-serif;font-weight:700;font-size:.82rem;margin-bottom:3px;">${escapeHtml(notif.title)}</div>
        <div style="font-size:.75rem;color:var(--text2);line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(notif.body||'')}</div>
      </div>
      <span style="font-size:.65rem;color:var(--text3);flex-shrink:0;margin-top:2px;">now</span>
    </div>`;

  if (notif.ticketId) {
    div.onclick = () => { openDetail(notif.ticketId); div.remove(); };
  }

  document.body.appendChild(div);
  // Animate in
  requestAnimationFrame(() => {
    div.style.transform = 'translateX(0)';
    div.style.opacity   = '1';
  });
  // Auto-remove after 5s
  setTimeout(() => {
    div.style.transform = 'translateX(360px)';
    div.style.opacity   = '0';
    setTimeout(() => div.remove(), 400);
  }, 5000);
}

function toggleNotifPanel() {
  const panel = document.getElementById('notifPanel');
  if (!panel) return;
  notifOpen = !notifOpen;
  panel.style.display = notifOpen ? 'block' : 'none';
  if (notifOpen) loadNotifPanel();
}

// Close panel when clicking outside
document.addEventListener('click', (e) => {
  if (notifOpen && !e.target.closest('#bellBtn') && !e.target.closest('#notifPanel')) {
    notifOpen = false;
    const p = document.getElementById('notifPanel');
    if (p) p.style.display = 'none';
  }
});

async function loadNotifPanel() {
  const list = document.getElementById('notifList');
  if (!list) return;
  try {
    const raw    = await api.getNotifications();
    const notifs = Array.isArray(raw) ? raw : [];
    if (notifs.length === 0) {
      list.innerHTML = '<div style="padding:32px;text-align:center;color:var(--text3);font-size:.82rem;">🔕 No notifications yet</div>';
      return;
    }
    const icons  = { message: '💬', assigned: '📌', completed: '✅', info: 'ℹ️' };
    const colors = { message: 'var(--accent)', assigned: 'var(--warning)', completed: 'var(--success)', info: 'var(--text2)' };
    list.innerHTML = notifs.map(n => `
      <div onclick="${n.ticket_id ? `openDetail('${n.ticket_id}');toggleNotifPanel()` : ''}"
           style="padding:12px 18px;border-bottom:1px solid var(--border);cursor:${n.ticket_id?'pointer':'default'};
                  background:${n.is_read?'transparent':'rgba(79,124,255,.04)'};
                  border-left:3px solid ${n.is_read?'transparent':(colors[n.type]||'var(--accent)')};
                  transition:background .15s;"
           onmouseover="this.style.background='var(--surface2)'"
           onmouseout="this.style.background='${n.is_read?'transparent':'rgba(79,124,255,.04)'}'">
        <div style="display:flex;align-items:flex-start;gap:10px;">
          <span style="font-size:1.1rem;flex-shrink:0;margin-top:1px;">${icons[n.type]||'🔔'}</span>
          <div style="flex:1;min-width:0;">
            <div style="font-family:'Outfit',sans-serif;font-weight:${n.is_read?'600':'700'};font-size:.82rem;margin-bottom:2px;">${escapeHtml(n.title)}</div>
            <div style="font-size:.75rem;color:var(--text2);line-height:1.4;">${escapeHtml(n.body||'')}</div>
            <div style="font-size:.68rem;color:var(--text3);margin-top:4px;">${timeAgo(n.created_at)}</div>
          </div>
          ${!n.is_read ? '<div style="width:7px;height:7px;border-radius:50%;background:var(--accent);flex-shrink:0;margin-top:6px;"></div>' : ''}
        </div>
      </div>`).join('');
  } catch (err) {
    list.innerHTML = `<div style="padding:20px;color:var(--danger);font-size:.8rem;">Error: ${err.message}</div>`;
  }
}

async function markAllNotifRead() {
  try {
    await api.markNotifRead();
    updateNotifBadge(0);
    loadNotifPanel();
  } catch (err) { showToast('Error: ' + err.message, 'error'); }
}

function showToast(msg, type) {
  const icons = { success:'✅', info:'ℹ️', error:'⚠️' };
  document.getElementById('toastIcon').textContent = icons[type] || 'ℹ️';
  document.getElementById('toastMsg').textContent  = msg;
  const toast = document.getElementById('toast');
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3500);
}
