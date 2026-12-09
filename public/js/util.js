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
export const hooks = { onUnauthorized: () => {}, onPasswordChange: () => {}, onWrite: () => {}, onSlow: () => {} };

// A thin bar at the top shows while anything is loading. It waits 150 ms first, so quick taps never flicker.
let inFlight = 0, barTimer;
function busy(delta) {
  inFlight += delta;
  clearTimeout(barTimer);
  if (inFlight > 0) barTimer = setTimeout(() => document.documentElement.classList.add('busy'), 150);
  else document.documentElement.classList.remove('busy');
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

// `quiet` is for background preloading: no bar and no "still working" message.
export async function api(path, { method = 'GET', body, quiet = false } = {}) {
  if (!quiet) busy(1);
  const slow = quiet ? 0 : setTimeout(() => hooks.onSlow(), 4500);
  try {
    for (let attempt = 0; ; attempt++) {
      const control = new AbortController();
      const timeout = setTimeout(() => control.abort(), 25_000);
      let response, data;
      try {
        response = await fetch('/api' + path, {
          method, credentials: 'same-origin', signal: control.signal,
          headers: body === undefined ? {} : { 'content-type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        data = await response.json().catch(() => ({}));
      } catch {
        // A lost request may or may not have reached the server, so only reads are tried again.
        if (method === 'GET' && attempt < 2 && navigator.onLine) { await pause(500 * (attempt + 1)); continue; }
        throw new ApiError(!navigator.onLine ? 'You are offline. Reconnect to save changes.'
          : control.signal.aborted ? 'The server is taking too long. Please try again.' : 'Could not reach the server. Try again.', 0, {});
      } finally { clearTimeout(timeout); }
      // 503 means the server or its database was still waking up and the request never ran, so it is safe to repeat.
      // 502, 504 and 500 are repeated for reads only.
      const notReady = response.status === 503 || (method === 'GET' && [500, 502, 504].includes(response.status));
      if (notReady && attempt < 2) { await pause(600 * (attempt + 1)); continue; }
      if (response.ok) { if (method !== 'GET') hooks.onWrite(); return data; }
      if (response.status === 401 && !path.startsWith('/auth/login')) hooks.onUnauthorized();
      if (response.status === 403 && data.code === 'PASSWORD_CHANGE_REQUIRED') hooks.onPasswordChange();
      throw new ApiError(data.error ?? 'Something went wrong.', response.status, data);
    }
  } finally {
    clearTimeout(slow);
    if (!quiet) busy(-1);
  }
}
