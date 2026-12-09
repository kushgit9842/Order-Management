// Tiny helpers: safe HTML templating, formatting, and the API client.

class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = s => new Safe(String(s));
const escMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => escMap[c]);
const part = v => v instanceof Safe ? v.s : Array.isArray(v) ? v.map(part).join('') : esc(v);
// html`<p>${userText}</p>` escapes every interpolation unless it is itself html`` / raw().
export const html = (strings, ...values) => new Safe(strings.reduce((out, s, i) => out + s + (i < values.length ? part(values[i]) : ''), ''));

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

// ---------- formatting (INR, IST) ----------
export const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
export const addDays = (ymd, n) => {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const inr = paise => {
  const rupees = paise / 100;
  return '₹' + rupees.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(rupees) ? 0 : 2, maximumFractionDigits: 2 });
};
export const toPaise = value => {
  const n = Number(String(value).replace(/,/g, '').trim());
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
};
export const toRupees = paise => String(paise / 100);
const dateParts = ymd => new Date(ymd + 'T00:00:00Z');
export const fmtDate = (ymd, opts = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Intl.DateTimeFormat('en-IN', { ...opts, timeZone: 'UTC' }).format(dateParts(ymd));
export const phoneDigits = phone => {
  const d = String(phone ?? '').replace(/\D/g, '');
  return d.length === 10 ? '91' + d : d;
};

// ---------- API ----------
export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data; }
}
export const hooks = { onUnauthorized: () => {}, onPasswordChange: () => {}, onWrite: () => {} };

export async function api(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch('/api' + path, {
      method, credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(navigator.onLine ? 'Could not reach the server. Try again.' : 'You are offline. Reconnect to save changes.', 0, {});
  }
  const data = await response.json().catch(() => ({}));
  if (response.ok) { if (method !== 'GET') hooks.onWrite(); return data; }
  if (response.status === 401 && !path.startsWith('/auth/login')) hooks.onUnauthorized();
  if (response.status === 403 && data.code === 'PASSWORD_CHANGE_REQUIRED') hooks.onPasswordChange();
  throw new ApiError(data.error ?? 'Something went wrong.', response.status, data);
}
