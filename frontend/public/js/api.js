// js/api.js - API Client
const API_BASE = '/api';

function getToken() { return localStorage.getItem('hd_token'); }
function setToken(t) { localStorage.setItem('hd_token', t); }
function clearToken() { localStorage.removeItem('hd_token'); localStorage.removeItem('hd_user'); }
function getUser() { try { return JSON.parse(localStorage.getItem('hd_user')); } catch { return null; } }
function setUser(u) { localStorage.setItem('hd_user', JSON.stringify(u)); }

async function request(method, path, body = null) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json' },
  };
  const token = getToken();
  if (token) opts.headers['Authorization'] = 'Bearer ' + token;
  if (body)  opts.body = JSON.stringify(body);

  const res = await fetch(API_BASE + path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

const api = {
  // Auth
  login:   (email, password) => request('POST', '/auth/login', { email, password }),
  me:      ()                => request('GET',  '/auth/me'),

  // Users
  getUsers:   ()       => request('GET',    '/users'),
  getUser:    (id)     => request('GET',    `/users/${id}`),
  createUser: (data)   => request('POST',   '/users', data),
  updateUser: (id, d)  => request('PUT',    `/users/${id}`, d),
  deleteUser: (id)     => request('DELETE', `/users/${id}`),

  // Tickets
  getTickets:      (params = {}) => request('GET', '/tickets?' + new URLSearchParams(params)),
  getMyTasks:      ()             => request('GET', '/tickets/my-tasks'),
  getNextTicketNo: ()             => request('GET', '/tickets/next-id'),
  completeTicket:  (id)           => request('PUT', `/tickets/${id}/complete`, {}),
  getTicketStats: ()            => request('GET', '/tickets/stats'),
  getTicket:      (id)          => request('GET', `/tickets/${id}`),
  createTicket:   (data)        => request('POST',   '/tickets', data),
  updateStatus:   (id, status)  => request('PUT',    `/tickets/${id}/status`, { status }),
  assignTicket:   (id, d)       => request('PUT',    `/tickets/${id}/assign`, d),
  deleteTicket:   (id)          => request('DELETE', `/tickets/${id}`),

  // Conversations
  getMessages: (ticketId)        => request('GET',  `/conversations/${ticketId}`),
  sendMessage: (ticketId, msg)   => request('POST', `/conversations/${ticketId}`, { message: msg }),

  // Activity
  getActivity: (limit = 20) => request('GET', `/activity?limit=${limit}`),

  // Notifications
  getNotifications: ()  => request('GET',  '/notifications'),
  markNotifRead:    ()  => request('POST', '/notifications/mark-read', {}),
};
