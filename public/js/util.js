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
export const nowIST = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
export const toMin = hhmm => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
export const fromMin = m => { const t = ((m % 1440) + 1440) % 1440; return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); };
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
export const dayLabel = ymd => {
  const t = todayIST();
  if (ymd === t) return 'Today';
  if (ymd === addDays(t, 1)) return 'Tomorrow';
  if (ymd === addDays(t, -1)) return 'Yesterday';
  return fmtDate(ymd, { weekday: 'long', day: 'numeric', month: 'short' });
};
export const fmtTime = hhmm => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};
export const endTime = (hhmm, duration) => {
  const total = (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) + duration) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};
export const durationLabel = m => m % 60 === 0 ? `${m / 60} hr` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr ${m % 60} min`;
export const phoneDigits = phone => {
  const d = String(phone ?? '').replace(/\D/g, '');
  return d.length === 10 ? '91' + d : d;
};

// ---------- API ----------
export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data; }
}
export const hooks = { onUnauthorized: () => {}, onPasswordChange: () => {} };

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
  if (response.ok) return data;
  if (response.status === 401 && !path.startsWith('/auth/login')) hooks.onUnauthorized();
  if (response.status === 403 && data.code === 'PASSWORD_CHANGE_REQUIRED') hooks.onPasswordChange();
  throw new ApiError(data.error ?? 'Something went wrong.', response.status, data);
}
