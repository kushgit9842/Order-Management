import { balanceMessage, confirmationMessage, reminderMessage } from './messages.js';
import {
  $, $$, ApiError, addDays, api, dayLabel, durationLabel, endTime, esc, fmtDate, fmtTime, hooks, html, inr,
  fromMin, nowIST, phoneDigits, raw, toMin, toPaise, toRupees, todayIST,
} from './util.js';

const app = $('#app');
const state = { user: null, services: null, clients: null };
let refocus = null; // id of a search box to refocus after its own re-render
let renderId = 0; // guards against slow responses painting over a newer screen

// ---------- icons ----------
const p = d => raw(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`);
const icon = {
  today: p('<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'),
  orders: p('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>'),
  calendar: p('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  clients: p('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/>'),
  more: p('<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>'),
  plus: p('<path d="M12 5v14M5 12h14"/>'),
  back: p('<path d="m15 18-6-6 6-6"/>'),
  close: p('<path d="M6 6l12 12M18 6 6 18"/>'),
  chev: p('<path d="m9 6 6 6-6 6"/>'),
  phone: p('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>'),
  chat: p('<path d="M21 12a8.5 8.5 0 0 1-12.5 7.5L3 21l1.5-5.5A8.5 8.5 0 1 1 21 12z"/>'),
  pin: p('<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'),
  trash: p('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  tag: p('<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1"/>'),
  chart: p('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  user: p('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/>'),
  shield: p('<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>'),
  download: p('<path d="M12 3v12m0 0-4-4m4 4 4-4M4 21h16"/>'),
  logout: p('<path d="M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M16 8l4 4-4 4M20 12H9"/>'),
  lock: p('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  install: p('<path d="M12 3v12m0 0-4-4m4 4 4-4M5 17v3h14v-3"/>'),
};

const chevEnd = raw(icon.chev.s.replace('<svg', '<svg class="chev"'));

// ---------- tiny UI helpers ----------
let toastTimer;
function toast(message, isError = false) {
  const el = $('#toast');
  el.textContent = message;
  el.className = 'show' + (isError ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, 2600);
}
const errMsg = e => e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';
const go = hash => { if (location.hash === hash) route(); else location.hash = hash; };

function applyBars(root = app) {
  $$('[data-w]', root).forEach(el => { el.style.width = el.dataset.w + '%'; });
}

// Sidebar (wide screens only; phones use the bottom bar). The active item follows the URL.
const SIDE = [
  ['today', 'Overview', '#/today', 'today'], ['orders', 'Orders', '#/orders', 'orders'], ['calendar', 'Calendar', '#/calendar', 'calendar'],
  ['clients', 'Clients', '#/clients', 'clients'], ['catalog', 'Catalog', '#/catalog', 'tag'], ['reports', 'Reports', '#/reports', 'chart'],
  ['free', 'Am I free?', '#/free', 'calendar'], ['collect', 'To collect', '#/collect', 'download'],
];
const sideBar = () => {
  const here = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] || 'today';
  const active = ['more', 'profile', 'admin'].includes(here) ? 'profile' : here;
  const u = state.user;
  return html`<aside class="side" aria-label="Sidebar">
    <a class="brand" href="#/today"><span class="logo">${icon.calendar}</span><span class="brand-name">${brand()}</span></a>
    <nav>${SIDE.map(([key, label, href, ic]) => html`<a href="${href}" ${active === key ? raw('aria-current="page"') : ''}>${icon[ic]}<span>${label}</span></a>`)}</nav>
    <a class="me" href="#/more" ${active === 'profile' ? raw('aria-current="page"') : ''}><span class="avatar">${(u.name || u.email || '?').trim()[0].toUpperCase()}</span><span>${u.name || u.email}</span></a>
  </aside>`;
};

function shell({ title, back, nav, fab, action, body }) {
  app.innerHTML = html`
    <div class="shell">
      ${state.user ? sideBar() : ''}
      ${!navigator.onLine ? html`<div class="offline-bar">Offline — showing saved data</div>` : ''}
      <header class="topbar">
        ${back ? '' : html`<span class="top-logo">${icon.calendar}</span>`}
        ${back ? html`<button class="icon-btn back" data-back="${back}" aria-label="Back">${icon.back}</button>` : ''}
        <h1>${title}</h1>
        <span class="top-action">${action ?? ''}</span>
        ${fab ? html`<button class="btn primary top-new" data-new-order="${fab === true ? '' : fab}">${icon.plus} New order</button>` : ''}
      </header>
      <main class="content">${body}</main>
      ${fab ? html`<button class="fab" data-new-order="${fab === true ? '' : fab}">${icon.plus} New order</button>` : ''}
      ${nav ? navBar(nav) : ''}
    </div>`.s;
  applyBars();
  window.scrollTo(0, 0);
}
const navBar = active => html`<nav class="nav" aria-label="Main">${[
  ['today', 'Today', '#/today'], ['orders', 'Orders', '#/orders'], ['calendar', 'Calendar', '#/calendar'],
  ['clients', 'Clients', '#/clients'], ['more', 'More', '#/more'],
].map(([key, label, href]) => html`<a href="${href}" ${active === key ? raw('aria-current="page"') : ''}>${icon[key]}<span>${label}</span></a>`)}</nav>`;

const skeleton = n => html`<div class="stack">${Array.from({ length: n }, () => html`<div class="skeleton"></div>`)}</div>`;

// ---------- sheet (bottom sheet / modal form) ----------
function openSheet({ title, body, submit = 'Save', onSubmit, onMount, cancel = 'Cancel' }) {
  const root = $('#sheet-root');
  root.innerHTML = html`
    <div class="backdrop" data-sheet-close>
      <form class="sheet" role="dialog" aria-modal="true" aria-label="${title}" novalidate>
        <header><h2>${title}</h2><button type="button" class="icon-btn" data-sheet-close aria-label="Close">${icon.close}</button></header>
        <div class="body">${body}<div class="error hidden" id="sheet-error" role="alert"></div></div>
        <footer>
          <button type="button" class="btn" data-sheet-close>${cancel}</button>
          ${onSubmit ? html`<button type="submit" class="btn primary">${submit}</button>` : ''}
        </footer>
      </form>
    </div>`.s;
  document.body.style.overflow = 'hidden';
  const form = $('.sheet', root);
  const close = () => { root.innerHTML = ''; document.body.style.overflow = ''; document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  const showError = message => { const el = $('#sheet-error'); el.textContent = message; el.classList.toggle('hidden', !message); };
  root.querySelectorAll('[data-sheet-close]').forEach(el => el.addEventListener('click', e => {
    if (el.classList.contains('backdrop') && e.target !== el) return;
    close();
  }));
  form.addEventListener('click', e => e.stopPropagation());
  if (onSubmit) {
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const button = $('button[type=submit]', form);
      button.disabled = true;
      showError('');
      try { await onSubmit(form, { close, showError }); }
      catch (error) { showError(errMsg(error)); }
      finally { button.disabled = false; }
    });
  }
  onMount?.(form, { close, showError });
  const first = $('input:not([type=hidden]), select, textarea', form);
  if (first && matchMedia('(hover: hover)').matches) first.focus();
  return { close, form, showError };
}
const field = (label, control, id) => html`<div class="field"><label for="${id}">${label}</label>${control}</div>`;
const val = (form, name) => (form.elements[name]?.value ?? '').trim();

// ---------- data ----------
async function loadServices(force = false) {
  if (!state.services || force) state.services = (await api('/services')).services;
  return state.services;
}
async function loadClients(force = false) {
  if (!state.clients || force) state.clients = (await api('/clients')).clients;
  return state.clients;
}
const brand = () => state.user.business_name || state.user.name || 'My orders';

// ---------- order pieces ----------
const payBadge = o => o.status === 'Cancelled' ? html`<span class="st cancelled">Cancelled</span>`
  : o.total - o.paid > 0 ? html`<span class="st due">${inr(o.total - o.paid)} due</span>`
    : html`<span class="st paid">Paid</span>`;

const orderCard = o => html`
  <div class="order ${o.status === 'Cancelled' ? 'cancelled' : ''}" data-go="#/orders/${o.id}" role="link" tabindex="0">
    <div class="dbadge"><b>${Number(o.date.slice(8))}</b><span>${fmtDate(o.date, { month: 'short' }).toUpperCase()}</span></div>
    <div class="grow"><div class="who">${o.client_name}</div><div class="meta">${fmtTime(o.time)} · ${o.items_summary || o.venue || 'No services'}</div></div>
    <div class="amt"><b>${inr(o.total)}</b>${payBadge(o)}</div>
  </div>`;

const groupByDate = orders => {
  const groups = [];
  for (const o of orders) {
    const last = groups[groups.length - 1];
    if (last?.date === o.date) last.items.push(o); else groups.push({ date: o.date, items: [o] });
  }
  return groups;
};
const groupedOrders = orders => groupByDate(orders).map(g => html`
  <div class="day-head">${dayLabel(g.date)}</div><div class="rows">${g.items.map(o => orderCard(o))}</div>`);

const emptyOrders = (message = 'No orders here yet.', hint = '') => html`
  <div class="empty"><b>${message}</b>${hint ? html`<span>${hint}</span>` : ''}<button class="btn primary" data-new-order="">${icon.plus} Add an order</button></div>`;

const greeting = () => {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(new Date()));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

// ---------- next-up card ----------
const waLink = (phone, text) => `https://wa.me/${phoneDigits(phone)}?text=${encodeURIComponent(text)}`;
const mapsLink = venue => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue)}`;

function nextUp(s) {
  const now = toMin(nowIST());
  const live = s.todayOrders.filter(o => o.status === 'Confirmed');
  const current = live.find(o => toMin(o.time) <= now && now < toMin(o.time) + o.duration_min);
  const o = current ?? live.find(x => toMin(x.time) > now) ?? s.upcoming[0];
  if (!o) return '';
  const today = o.date === s.today;
  const wait = toMin(o.time) - now;
  const buffer = state.user.buffer_min;
  let headline;
  if (current) headline = 'Happening now';
  else if (today) headline = wait < 60 ? `In ${wait} min` : `In ${Math.floor(wait / 60)} hr${wait % 60 ? ' ' + (wait % 60) + ' min' : ''}`;
  else headline = dayLabel(o.date);
  const leave = !current && today && o.venue && wait > buffer ? fromMin(toMin(o.time) - buffer) : '';
  const hi = 'Hi ' + o.client_name + ', I am on my way. See you soon!';
  return html`<section class="nextup">
    <div class="nu-top"><span class="nu-label">${current ? 'Now' : 'Next up'}</span><b class="nu-when">${headline}</b></div>
    <a class="nu-who" href="#/orders/${o.id}">${o.client_name}</a>
    <div class="nu-meta">${fmtTime(o.time)} – ${fmtTime(endTime(o.time, o.duration_min))}${o.venue ? ' · ' + o.venue : ''}</div>
    ${leave ? html`<div class="nu-leave">Leave by <b>${fmtTime(leave)}</b> to arrive on time</div>` : ''}
    <div class="quick">
      ${o.client_phone ? html`<a href="tel:${o.client_phone}">${icon.phone}Call</a><a target="_blank" rel="noopener" href="${waLink(o.client_phone, hi)}">${icon.chat}On my way</a>` : ''}
      ${o.venue ? html`<a target="_blank" rel="noopener" href="${mapsLink(o.venue)}">${icon.pin}Directions</a>` : ''}
      ${today && toMin(o.time) <= now ? html`<button data-done="${o.id}">Mark done</button>` : ''}
    </div></section>`;
}

const daysSince = ymd => Math.round((Date.parse(todayIST() + 'T00:00:00Z') - Date.parse(ymd + 'T00:00:00Z')) / 86_400_000);
const since = oldest => { const d = daysSince(oldest); return d > 0 ? `${d} ${d === 1 ? 'day' : 'days'} overdue` : d === 0 ? 'Due today' : 'Upcoming booking'; };

function collectRow(c) {
  return html`<div class="row collect"><a class="grow" href="#/clients/${c.client_id}"><b>${c.name}</b>
    <div class="muted small">${since(c.oldest)}${c.orders > 1 ? ' · ' + c.orders + ' orders' : ''}</div></a>
    <b class="st due">${inr(c.due)}</b>
    ${c.phone ? html`<a class="icon-btn wa" target="_blank" rel="noopener" aria-label="Remind ${c.name} on WhatsApp" href="${waLink(c.phone, balanceMessage(c, state.user))}">${icon.chat}</a>` : ''}</div>`;
}

function setupCard(s, services) {
  let hidden = false;
  try { hidden = localStorage.getItem('setup-hidden') === '1'; } catch { /* private mode */ }
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const steps = [
    { done: services.length > 0, label: 'Add your services and prices', hint: 'So a new order takes seconds', href: '#/catalog' },
    { done: Boolean(state.user.upi_id), label: 'Add your UPI ID', hint: 'It goes into your payment reminders', href: '#/profile' },
    { done: s.orderCount > 0, label: 'Save your first order', hint: 'See it appear on this screen', order: true },
    { done: installed, label: 'Put the app on your home screen', hint: installPrompt ? 'One tap to install' : 'Browser menu → Add to Home Screen', install: Boolean(installPrompt) },
  ];
  const left = steps.filter(x => !x.done).length;
  if (!left || (hidden && s.orderCount > 0)) return '';
  return html`<section class="card stack setup"><div class="row between"><b class="serif">Get set up · ${steps.length - left} of ${steps.length}</b>
      ${s.orderCount > 0 ? html`<button class="link-btn small" data-hide-setup>Hide</button>` : ''}</div>
    <div class="bar"><i data-w="${Math.round((steps.length - left) / steps.length * 100)}"></i></div>
    <div class="list">${steps.map(x => {
      const mark = x.done ? html`<span class="tick on" aria-label="Done">✓</span>` : html`<span class="tick" aria-hidden="true"></span>`;
      const inner = html`${mark}<div class="grow"><b>${x.label}</b><div class="muted small">${x.hint}</div></div>`;
      if (x.done) return html`<div class="item done">${inner}</div>`;
      if (x.order) return html`<button class="item" data-new-order="">${inner}${chevEnd}</button>`;
      if (x.install) return html`<button class="item" data-install>${inner}${chevEnd}</button>`;
      if (x.href) return html`<a class="item" href="${x.href}">${inner}${chevEnd}</a>`;
      return html`<div class="item">${inner}</div>`;
    })}</div></section>`;
}

function moneyCard(s, monthName) {
  const thisM = s.trend[s.trend.length - 1], lastM = s.trend[s.trend.length - 2];
  const delta = lastM.received > 0 ? Math.round((thisM.received - lastM.received) / lastM.received * 100) : null;
  const goalPct = s.goal > 0 ? Math.min(100, Math.round(thisM.received / s.goal * 100)) : 0;
  const peak = Math.max(1, ...s.trend.map(t => t.received));
  const lastName = fmtDate(lastM.month + '-01', { month: 'long' });
  return html`<section class="stack"><div class="section-title"><h2>My money</h2><a href="#/reports">Details</a></div>
    <div class="card stack money">
      <div><div class="muted small">Received in ${monthName}</div>
        <div class="money-big">${inr(thisM.received)}</div>
        ${delta === null ? '' : html`<div class="small ${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta)}% vs ${lastName}</div>`}</div>
      ${s.goal > 0 ? html`<div class="stack tight"><div class="row between small"><span>${goalPct}% of your ${inr(s.goal)} goal</span>
          <span class="muted">${thisM.received >= s.goal ? 'Goal reached' : inr(s.goal - thisM.received) + ' to go'}</span></div>
          <div class="bar" role="progressbar" aria-valuenow="${goalPct}" aria-valuemin="0" aria-valuemax="100"><i data-w="${goalPct}"></i></div></div>`
        : html`<a class="small" href="#/profile"><b>Set a monthly goal</b> to track your progress</a>`}
      <div class="strip"><div class="cell"><span>Orders</span><b>${s.stats.orders}</b></div>
        <div class="cell"><span>Booked</span><b>${inr(s.stats.revenue)}</b></div>
        <div class="cell due"><span>To collect</span><b>${inr(s.owed.total)}</b></div></div>
      <div class="trend" aria-label="Received in the last six months">${s.trend.map(t => html`
        <div class="trend-row"><span>${fmtDate(t.month + '-01', { month: 'short' })}</span>
          <div class="bar thin"><i data-w="${Math.round(t.received / peak * 100)}"></i></div><b>${inr(t.received)}</b></div>`)}</div>
    </div></section>`;
}

function tomorrowCard(list) {
  if (!list.length) return '';
  return html`<section class="stack"><div class="section-title"><h2>Tomorrow</h2><span class="muted small">${list.length} ${list.length === 1 ? 'client' : 'clients'}</span></div>
    <div class="list">${list.map(o => html`<div class="row"><a class="grow plain" href="#/orders/${o.id}"><b>${o.client_name}</b>
      <div class="muted small">${fmtTime(o.time)}${o.venue ? ' · ' + o.venue : ''}</div></a>
      ${o.client_phone ? html`<a class="btn small" target="_blank" rel="noopener" href="${waLink(o.client_phone, reminderMessage(o, state.user))}">${icon.chat} Remind</a>` : html`<span class="muted small">No phone</span>`}</div>`)}</div></section>`;
}

function collectCard(owed) {
  if (!owed.clients.length) return '';
  return html`<section class="stack"><div class="section-title"><h2>To collect</h2><a href="#/collect">See all</a></div>
    <div class="card collect-total"><span class="muted">Pending from ${owed.clients.length} ${owed.clients.length === 1 ? 'client' : 'clients'}</span><b class="serif">${inr(owed.total)}</b></div>
    <div class="list">${owed.clients.slice(0, 3).map(collectRow)}</div></section>`;
}

async function viewCollect(id) {
  shell({ title: 'Money to collect', back: '#/today', body: skeleton(3) });
  const owed = await api('/collect');
  if (id !== renderId) return;
  shell({
    title: 'Money to collect', back: '#/today',
    body: owed.clients.length ? html`
      <div class="card collect-total"><span class="muted">Total pending</span><b class="serif">${inr(owed.total)}</b></div>
      <p class="muted small">Tap the chat icon to send a polite reminder with your UPI ID. It opens in WhatsApp for you to send.${state.user.upi_id ? '' : html` <a href="#/profile"><b>Add your UPI ID</b></a> so it is included.`}</p>
      <div class="list">${owed.clients.map(collectRow)}</div>`
      : html`<div class="empty"><b>Nothing pending</b><span>Every booking is fully paid.</span></div>`,
  });
}

const minsOf = hhmm => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
async function viewFree(id, query) {
  const asked = new URLSearchParams(query).get('d') ?? '';
  const d = /^20\d{2}-\d{2}-\d{2}$/.test(asked) ? asked : todayIST();
  shell({ title: 'Am I free?', back: '#/today', body: skeleton(3) });
  const [day, { blocks }] = await Promise.all([api('/free?date=' + d), api('/blocks')]);
  if (id !== renderId) return;
  const verdict = day.block ? 'Not available' : day.orders.length === 0 ? 'Free all day' : day.gaps.length ? 'Partly free' : 'Fully booked';
  const tone = day.block || !day.gaps.length ? 'busy' : day.orders.length ? 'part' : 'free';
  shell({
    title: 'Am I free?', back: '#/today',
    body: html`
      <div class="field"><label for="free-date">Pick a date</label><input id="free-date" type="date" value="${d}"></div>
      <section class="card verdict ${tone}"><div class="muted small">${fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        <b class="serif">${verdict}</b>${day.block?.note ? html`<div class="muted">${day.block.note}</div>` : ''}</section>
      ${day.orders.length ? html`<div class="section-title"><h2>Booked</h2></div><div class="rows">${day.orders.map(o => orderCard(o))}</div>` : ''}
      ${day.gaps.length ? html`<div class="section-title"><h2>Open slots</h2></div><div class="list">${day.gaps.map(g => html`<div class="row between"><span>${fmtTime(g.from)} – ${fmtTime(g.to)}</span><span class="muted small">${durationLabel(minsOf(g.to) - minsOf(g.from))}</span></div>`)}</div>
        <p class="muted small">Slots keep your ${state.user.buffer_min}-minute travel buffer around bookings. Showing 6 am to 10 pm.</p>` : ''}
      <div class="stack">
        ${day.block ? html`<button class="btn block" data-unblock="${day.block.id}">Make this day available</button>`
          : html`<button class="btn primary block" data-new-order="${d}">${icon.plus} Add an order on this day</button><button class="btn block" data-block="${d}">Mark as not available</button>`}
      </div>
      <div class="section-title"><h2>Your days off</h2></div>
      ${blocks.length ? html`<div class="list">${blocks.map(b => html`<div class="row"><a class="grow plain" href="#/free?d=${b.date}"><b>${fmtDate(b.date, { weekday: 'short', day: 'numeric', month: 'short' })}</b><div class="muted small">${b.note || 'Not available'}</div></a>
        <button class="icon-btn" data-unblock="${b.id}" aria-label="Remove day off">${icon.trash}</button></div>`)}</div>`
        : html`<p class="muted">No days off marked. Block leave, travel or festival days so you never double-book.</p>`}
      <button class="btn block" data-block-range="">Block several days</button>`,
  });
  $('#free-date').addEventListener('change', e => { if (e.target.value) go('#/free?d=' + e.target.value); });
  app.onclick = async e => {
    const un = e.target.closest('[data-unblock]');
    if (un) {
      try { await api('/blocks/' + un.dataset.unblock, { method: 'DELETE' }); toast('Day is available again'); route(); }
      catch (error) { toast(errMsg(error), true); }
      return;
    }
    const one = e.target.closest('[data-block]');
    const range = e.target.closest('[data-block-range]');
    if (!one && !range) return;
    const start = one ? one.dataset.block : d;
    openSheet({
      title: range ? 'Block several days' : 'Mark as not available', submit: 'Save',
      body: html`<div class="grid2">${field(range ? 'From' : 'Date', html`<input id="b-from" type="date" name="from" required value="${start}">`, 'b-from')}
        ${range ? field('To', html`<input id="b-to" type="date" name="to" required value="${start}">`, 'b-to') : ''}</div>
        ${field('Note (optional)', html`<input id="b-note" name="note" maxlength="120" placeholder="e.g. Out of town">`, 'b-note')}`,
      onSubmit: async (form, { close }) => {
        await api('/blocks', { method: 'POST', body: { date: val(form, 'from'), end_date: range ? val(form, 'to') : '', note: val(form, 'note') } });
        close(); toast('Saved'); route();
      },
    });
  };
}

async function markDone(orderId) {
  const o = await api('/orders/' + orderId);
  await api('/orders/' + orderId, { method: 'PUT', body: {
    client_name: o.client_name, client_phone: o.client_phone, date: o.date, time: o.time, duration_min: o.duration_min,
    venue: o.venue, notes: o.notes, discount: o.discount, status: 'Completed', allowConflict: true,
    items: o.items.map(i => ({ service_id: i.service_id, name: i.name, price: i.price, qty: i.qty })),
  } });
}

// ---------- screens ----------
const periodSelect = s => html`<select class="period" id="period" aria-label="Period">${[...s.trend].reverse().map(t =>
  html`<option value="${t.month}" ${t.month === s.month ? raw('selected') : ''}>${t.month === s.today.slice(0, 7) ? 'This month' : fmtDate(t.month + '-01', { month: 'long', year: 'numeric' })}</option>`)}</select>`;

const summaryCards = s => html`<div class="stats">${[
  [icon.orders, '', 'Total orders', s.stats.orders], [icon.calendar, '', 'Upcoming', s.stats.upcoming],
  [raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>'), 'ok', 'Completed', s.stats.completed],
  [raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 5h10M7 9h10M7 5c5 0 6 3 3 6l-3 2 6 6"/></svg>'), 'ok', 'Money received', inr(s.stats.received)],
  [icon.download, 'due', 'Balance due', inr(s.stats.due)],
].map(([ic, tone, label, value]) => html`<div class="stat"><span class="ic ${tone}">${ic}</span><span>${label}</span><b>${value}</b></div>`)}</div>`;

async function viewToday(id, query = '') {
  shell({ title: 'Overview', nav: 'today', fab: true, body: skeleton(4) });
  const asked = new URLSearchParams(query).get('m') ?? '';
  const s = await api('/summary' + (/^20\d{2}-(0[1-9]|1[0-2])$/.test(asked) ? '?month=' + asked : ''));
  if (id !== renderId) return;
  const services = await loadServices().catch(() => []);
  if (id !== renderId) return;
  const monthName = fmtDate(s.today, { month: 'long' });
  const first = (state.user.name || '').trim().split(/\s+/)[0];
  const n = s.todayOrders.length, more = s.upcoming.length;
  const line = n
    ? html`<b>${n} ${n === 1 ? 'order' : 'orders'}</b> today${more ? `, ${more} more this week` : ''}.`
    : more ? html`Nothing today. ${more} coming up this week.` : html`A clear week ahead.`;
  const shown = new Set([...s.todayOrders, ...s.upcoming].map(o => o.id));
  const dues = s.dues.filter(o => !shown.has(o.id));
  shell({
    title: 'Overview', nav: 'today', fab: true,
    body: html`
      <section class="greet"><div class="date">${fmtDate(s.today, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        <h2>${greeting()}${first ? ', ' + first : ''}</h2><p>${line}</p></section>
      <div class="quick home-quick">
        <button data-new-order="">${icon.plus}New order</button>
        <a href="#/free">${icon.calendar}Am I free?</a>
        <a href="#/collect">${icon.chart}To collect</a>
      </div>
      ${nextUp(s)}
      ${setupCard(s, services)}
      <section class="stack"><div class="head-row"><h2>Order summary</h2>${periodSelect(s)}</div>${summaryCards(s)}</section>
      <div class="cols"><div class="col">
      <section class="stack"><div class="section-title"><h2>Today</h2></div>
        ${n ? html`<div class="rows">${s.todayOrders.map(o => orderCard(o))}</div>` : html`<div class="empty"><b>Nothing booked today</b><span>Enjoy the day, or add a booking.</span><button class="btn primary" data-new-order="">${icon.plus} Add an order</button></div>`}</section>
      ${more ? html`<section class="stack"><div class="section-title"><h2>Coming up</h2><a href="#/orders">All orders</a></div>${groupedOrders(s.upcoming)}</section>` : ''}
      </div><div class="col">
      ${tomorrowCard(s.tomorrow)}
      ${collectCard(s.owed)}
      </div></div>
      ${moneyCard(s, monthName)}`,
  });
  $('#period')?.addEventListener('change', e => go('#/today?m=' + e.target.value));
  app.onclick = async e => {
    if (e.target.closest('[data-install]') && installPrompt) { installPrompt.prompt(); installPrompt = null; return; }
    if (e.target.closest('[data-hide-setup]')) { try { localStorage.setItem('setup-hidden', '1'); } catch { /* private mode */ } return route(); }
    const done = e.target.closest('[data-done]');
    if (!done) return;
    done.disabled = true;
    try { await markDone(done.dataset.done); toast('Marked as completed'); route(); }
    catch (error) { toast(errMsg(error), true); done.disabled = false; }
  };
}

const VIEWS = [['upcoming', 'Upcoming'], ['all', 'All orders'], ['past', 'Past'], ['due', 'Unpaid'], ['Confirmed', 'Confirmed'], ['Completed', 'Completed'], ['Cancelled', 'Cancelled']];
const YMD = /^20\d{2}-\d{2}-\d{2}$/;
async function viewOrders(id, query) {
  const params = new URLSearchParams(query);
  const view = params.get('due') === '1' ? 'due' : VIEWS.some(([k]) => k === params.get('f')) ? params.get('f') : 'upcoming';
  const q = params.get('q') ?? '';
  const from = YMD.test(params.get('from') ?? '') ? params.get('from') : '';
  const to = YMD.test(params.get('to') ?? '') ? params.get('to') : '';
  const today = todayIST();
  const build = offset => {
    const sp = new URLSearchParams({ limit: '30', offset: String(offset) });
    if (q) sp.set('q', q);
    if (['Confirmed', 'Completed', 'Cancelled'].includes(view)) sp.set('status', view);
    if (view === 'due') sp.set('due', '1');
    if (from || to) {
      if (from) sp.set('from', from);
      if (to) sp.set('to', to);
    } else if (view === 'upcoming') { sp.set('from', today); sp.set('status', 'Confirmed'); }
    else if (view === 'past') { sp.set('to', addDays(today, -1)); sp.set('sort', 'desc'); }
    else sp.set('sort', 'desc');
    return '/orders?' + sp;
  };
  const link = patch => {
    const sp = new URLSearchParams(params);
    sp.delete('due');
    sp.set('f', view);
    for (const [k, v] of Object.entries(patch)) v ? sp.set(k, v) : sp.delete(k);
    return '#/orders?' + sp;
  };
  shell({ title: 'Orders', nav: 'orders', fab: true, body: html`
    <div class="page-head"><div><h2>Orders</h2><p>Find orders by customer, date, or status.</p></div></div>
    <section class="panel"><h2 class="panel-title">Order list</h2>
      <div class="filter-row">
        <input type="search" id="order-search" placeholder="Search name, phone or venue" value="${q}" aria-label="Search orders" enterkeyhint="search">
        <select id="order-view" aria-label="Show">${VIEWS.map(([k, label]) => html`<option value="${k}" ${k === view ? raw('selected') : ''}>${label}</option>`)}</select>
      </div>
      <div class="range">
        <label for="d-from"><span>From</span><input id="d-from" type="date" value="${from}"></label>
        <label for="d-to"><span>To</span><input id="d-to" type="date" value="${to}"></label>
      </div>
      <div class="muted small" id="order-count">Loading…</div>
      <div id="order-list">${skeleton(3)}</div></section>
    <section class="panel" id="order-cal"></section>` });
  const keepFocus = () => { const el = refocus && $('#' + refocus); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } refocus = null; };
  keepFocus();
  paintMiniCalendar(id, params, from && from === to ? from : '', link);
  const { orders, hasMore } = await api(build(0));
  if (id !== renderId) return;
  const list = $('#order-list');
  const paint = (items, more) => {
    $('#order-count').textContent = items.length ? `${items.length}${more ? '+' : ''} ${items.length === 1 && !more ? 'order' : 'orders'} found` : '';
    list.innerHTML = (items.length ? html`<div class="rows">${items.map(orderCard)}</div>` : emptyOrders(q || from || to ? 'No orders match.' : 'No orders here yet.')).s
      + (more ? '<button class="btn block" id="load-more">Load more</button>' : '');
  };
  let all = orders;
  paint(all, hasMore);
  list.addEventListener('click', async e => {
    if (e.target.id !== 'load-more') return;
    e.target.disabled = true;
    try {
      const next = await api(build(all.length));
      all = all.concat(next.orders);
      paint(all, next.hasMore);
    } catch (error) { toast(errMsg(error), true); e.target.disabled = false; }
  });
  $('#order-view').addEventListener('change', e => go(link({ f: e.target.value })));
  $('#d-from').addEventListener('change', e => go(link({ from: e.target.value })));
  $('#d-to').addEventListener('change', e => go(link({ to: e.target.value })));
  let timer;
  $('#order-search').addEventListener('input', e => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      history.replaceState(null, '', link({ q: e.target.value.trim() }));
      refocus = 'order-search';
      route();
    }, 350);
  });
}

async function paintMiniCalendar(id, params, selected, link) {
  const today = todayIST();
  const wanted = params.get('m') ?? (selected || today).slice(0, 7);
  const month = /^20\d{2}-(0[1-9]|1[0-2])$/.test(wanted) ? wanted : today.slice(0, 7);
  const first = new Date(month + '-01T00:00:00Z');
  const daysIn = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const { orders } = await api(`/orders?from=${month}-01&to=${month}-${String(daysIn).padStart(2, '0')}&limit=200`);
  const el = $('#order-cal');
  if (id !== renderId || !el) return;
  const counts = {};
  orders.filter(o => o.status !== 'Cancelled').forEach(o => { counts[o.date] = (counts[o.date] ?? 0) + 1; });
  const shift = n => { const d = new Date(first); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
  el.innerHTML = html`
    <div class="cal-head"><button class="icon-btn" data-go="${link({ m: shift(-1) })}" aria-label="Previous month">${icon.back}</button>
      <h2>${fmtDate(month + '-01', { month: 'long', year: 'numeric' })}</h2>
      <button class="icon-btn" data-go="${link({ m: shift(1) })}" aria-label="Next month">${icon.chev}</button></div>
    <div class="cal" role="grid">
      ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => html`<div class="dow">${d}</div>`)}
      ${Array.from({ length: (first.getUTCDay() + 6) % 7 }, () => html`<div class="pad"></div>`)}
      ${Array.from({ length: daysIn }, (_, i) => {
        const d = `${month}-${String(i + 1).padStart(2, '0')}`;
        const on = d === selected;
        return html`<button class="day ${d === today ? 'today' : ''}" data-go="${link(on ? { from: '', to: '', m: month } : { from: d, to: d, m: month })}" aria-pressed="${on}" aria-label="${fmtDate(d)}">${i + 1}<span class="dots">${raw('<i></i>'.repeat(Math.min(counts[d] ?? 0, 3)))}</span></button>`;
      })}
    </div>`.s;
}

async function viewOrder(id, orderId) {
  shell({ title: 'Order', back: '#/orders', body: skeleton(3) });
  const o = await api('/orders/' + orderId);
  if (id !== renderId) return;
  const balance = o.total - o.paid;
  const pct = o.total ? Math.min(100, Math.round(o.paid / o.total * 100)) : 100;
  const wa = phoneDigits(o.client_phone);
  const message = confirmationMessage(o, state.user);
  shell({
    title: o.client_name, back: '#/orders',
    action: html`<button class="icon-btn" data-edit-order aria-label="Edit order">${raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>')}</button>`,
    body: html`
      <section>
        <div class="when-big">${fmtDate(o.date, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        <div class="muted">${fmtTime(o.time)} – ${fmtTime(endTime(o.time, o.duration_min))} · ${durationLabel(o.duration_min)}</div>
        <div class="status-line"><span class="badge ${o.status}">${o.status}</span>${payBadge(o)}</div>
      </section>
      ${o.client_phone || o.venue ? html`<div class="quick">
        ${o.client_phone ? html`<a href="tel:${o.client_phone}">${icon.phone}Call</a>
          <a target="_blank" rel="noopener" href="https://wa.me/${wa}?text=${encodeURIComponent(message)}">${icon.chat}Send details</a>` : ''}
        ${o.venue ? html`<a target="_blank" rel="noopener" href="${mapsLink(o.venue)}">${icon.pin}Directions</a>` : ''}</div>` : ''}
      ${o.venue || o.client_phone || o.notes ? html`<div class="card stack">
        <dl class="kv">${o.venue ? html`<dt>Venue</dt><dd>${o.venue}</dd>` : ''}${o.client_phone ? html`<dt>Phone</dt><dd>${o.client_phone}</dd>` : ''}</dl>
        ${o.notes ? html`<p class="muted">${o.notes}</p>` : ''}</div>` : ''}
      <section class="stack"><div class="section-title"><h2>Services</h2></div>
        <div class="list">${o.items.map(i => html`<div class="row between"><span>${i.name}${i.qty > 1 ? ` × ${i.qty}` : ''}</span><span>${inr(i.price * i.qty)}</span></div>`)}
          ${o.discount ? html`<div class="row between muted"><span>Discount</span><span>− ${inr(o.discount)}</span></div>` : ''}
          <div class="total-row"><span>Total</span><span>${inr(o.total)}</span></div></div></section>
      <section class="stack"><div class="section-title"><h2>Payments</h2></div>
        <div class="card stack">
          <div class="pay-sum">${inr(o.paid)} <small>of ${inr(o.total)} received</small></div>
          <div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i data-w="${pct}"></i></div>
          ${o.status === 'Cancelled' ? '' : balance > 0 ? html`<button class="btn primary block" data-add-payment>${icon.plus} Record a payment</button>` : html`<p class="st paid">Fully paid</p>`}
        </div>
        ${o.payments.length ? html`<div class="list">${o.payments.map(pm => html`
          <div class="row"><div class="grow"><b>${inr(pm.amount)}</b> <span class="muted">· ${pm.method}</span>
            <div class="muted small">${fmtDate(pm.date)}${pm.note ? ' · ' + pm.note : ''}</div></div>
            <button class="icon-btn" data-del-payment="${pm.id}" aria-label="Delete payment">${icon.trash}</button></div>`)}</div>` : ''}</section>
      <div class="stack">
        ${o.status === 'Confirmed' ? html`<button class="btn block" data-status="Completed">Mark as completed</button>
          <button class="link-btn danger" data-status="Cancelled">Cancel this order</button>` : html`<button class="btn block" data-status="Confirmed">Reopen order</button>`}
      </div>`,
  });
  const body = o2 => ({
    client_name: o2.client_name, client_phone: o2.client_phone, date: o2.date, time: o2.time, duration_min: o2.duration_min,
    venue: o2.venue, notes: o2.notes, discount: o2.discount,
    items: o2.items.map(i => ({ service_id: i.service_id, name: i.name, price: i.price, qty: i.qty })),
  });
  app.onclick = async e => {
    if (e.target.closest('[data-edit-order]')) return orderForm({ order: o });
    if (e.target.closest('[data-add-payment]')) return paymentForm(o);
    const del = e.target.closest('[data-del-payment]');
    if (del && confirm('Delete this payment?')) {
      try { await api('/payments/' + del.dataset.delPayment, { method: 'DELETE' }); toast('Payment deleted'); route(); }
      catch (error) { toast(errMsg(error), true); }
    }
    const st = e.target.closest('[data-status]');
    if (st) {
      const status = st.dataset.status;
      if (status === 'Cancelled' && !confirm('Cancel this order?')) return;
      try {
        await api('/orders/' + o.id, { method: 'PUT', body: { ...body(o), status } });
        toast(status === 'Completed' ? 'Marked completed' : status === 'Cancelled' ? 'Order cancelled' : 'Order reopened');
        route();
      } catch (error) {
        if (error.data?.conflict && confirm(`This overlaps ${error.data.conflict.client_name} at ${fmtTime(error.data.conflict.time)}. Reopen anyway?`)) {
          await api('/orders/' + o.id, { method: 'PUT', body: { ...body(o), status, allowConflict: true } }).then(() => route()).catch(x => toast(errMsg(x), true));
        } else if (!error.data?.conflict) toast(errMsg(error), true);
      }
    }
  };
}

function paymentForm(order) {
  const balance = order.total - order.paid;
  openSheet({
    title: 'Add payment', submit: 'Save payment',
    body: html`
      <p class="muted">Balance due: <b>${inr(balance)}</b></p>
      ${field('Amount (₹)', html`<input id="pm-amount" name="amount" inputmode="decimal" required value="${toRupees(balance)}">`, 'pm-amount')}
      <div class="grid2">
        ${field('Method', html`<select id="pm-method" name="method">${['UPI', 'Cash', 'Card', 'Bank transfer'].map(m => html`<option>${m}</option>`)}</select>`, 'pm-method')}
        ${field('Date', html`<input id="pm-date" type="date" name="date" required value="${todayIST()}">`, 'pm-date')}
      </div>
      ${field('Note (optional)', html`<input id="pm-note" name="note" maxlength="200" placeholder="Reference or note">`, 'pm-note')}`,
    onSubmit: async (form, { close }) => {
      const amount = toPaise(val(form, 'amount'));
      if (!(amount > 0)) throw new ApiError('Enter a valid amount.');
      await api(`/orders/${order.id}/payments`, { method: 'POST', body: { amount, method: val(form, 'method'), date: val(form, 'date'), note: val(form, 'note') } });
      close(); toast('Payment saved'); route();
    },
  });
}

function offerConfirmation(o, id) {
  toast('Order saved');
  if (!o.client_phone) return;
  const text = confirmationMessage(o, state.user);
  openSheet({
    title: 'Send confirmation', submit: 'Open WhatsApp', cancel: 'Not now',
    body: html`<p class="muted">Send ${o.client_name} the booking details on WhatsApp. You can edit the message before sending.</p><pre class="msg">${text}</pre>`,
    onSubmit: (form, { close }) => { window.open(waLink(o.client_phone, text), '_blank', 'noopener'); close(); },
  });
}

const DURATIONS = [30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480];
async function orderForm({ order, prefill = {} } = {}) {
  let services = [], clients = [];
  try { [services, clients] = await Promise.all([loadServices(), loadClients()]); } catch { /* custom items still work */ }
  const editing = Boolean(order);
  const o = order ?? { client_name: '', client_phone: '', date: todayIST(), time: '10:00', duration_min: 60, venue: '', notes: '', discount: 0, status: 'Confirmed', items: [], ...prefill };
  let rows = o.items.map(i => ({ service_id: i.service_id, name: i.name, price: i.price, qty: i.qty, duration: 0 }));
  let durationTouched = editing;
  const durations = DURATIONS.includes(o.duration_min) ? DURATIONS : [...DURATIONS, o.duration_min].sort((a, b) => a - b);
  const active = services.filter(s => s.active);
  const categories = [...new Set(active.map(s => s.category))];

  const rowsHtml = () => rows.length ? html`${rows.map((r, i) => html`
    <div class="item-row" data-row="${i}">
      <div class="field full"><label for="r-name-${i}">Item</label><input id="r-name-${i}" data-f="name" value="${r.name}" maxlength="120" placeholder="Service name"></div>
      <div class="field"><label for="r-price-${i}">Price (₹)</label><input id="r-price-${i}" data-f="price" inputmode="decimal" value="${toRupees(r.price)}"></div>
      <div class="field"><label for="r-qty-${i}">Qty</label><input id="r-qty-${i}" data-f="qty" inputmode="numeric" value="${r.qty}"></div>
      <button type="button" class="icon-btn" data-remove="${i}" aria-label="Remove item">${icon.trash}</button>
    </div>`)}` : html`<p class="muted small">No services added yet.</p>`;

  const sheet = openSheet({
    title: editing ? 'Edit order' : 'New order', submit: editing ? 'Save changes' : 'Save order',
    body: html`
      <datalist id="client-list">${clients.map(c => html`<option value="${c.name}"></option>`)}</datalist>
      ${field('Client name', html`<input id="f-name" name="client_name" list="client-list" required maxlength="100" autocomplete="off" value="${o.client_name}">`, 'f-name')}
      ${field('Phone', html`<input id="f-phone" name="client_phone" type="tel" inputmode="tel" maxlength="30" value="${o.client_phone}">`, 'f-phone')}
      <div class="grid2">
        ${field('Date', html`<input id="f-date" type="date" name="date" required value="${o.date}">`, 'f-date')}
        ${field('Start time', html`<input id="f-time" type="time" name="time" required value="${o.time}">`, 'f-time')}
      </div>
      ${field('Duration', html`<select id="f-duration" name="duration_min">${durations.map(d => html`<option value="${d}" ${d === o.duration_min ? raw('selected') : ''}>${durationLabel(d)}</option>`)}</select>`, 'f-duration')}
      ${field('Venue / address', html`<input id="f-venue" name="venue" maxlength="180" value="${o.venue}">`, 'f-venue')}
      <div class="field"><span class="lbl">Services</span>
        <div class="stack" id="rows">${rowsHtml()}</div>
        <select id="add-service" aria-label="Add a service">
          <option value="">+ Add a service</option>
          ${categories.map(c => html`<optgroup label="${c}">${active.filter(s => s.category === c).map(s => html`<option value="${s.id}">${s.name} — ${inr(s.price)}</option>`)}</optgroup>`)}
          <option value="custom">Custom item…</option>
        </select></div>
      ${field('Discount (₹)', html`<input id="f-discount" name="discount" inputmode="decimal" value="${toRupees(o.discount)}">`, 'f-discount')}
      <div class="total-box"><span>Total</span><span id="total"></span></div>
      ${editing ? '' : html`<div class="grid2">${field('Advance received (₹)', html`<input id="f-adv" name="advance" inputmode="decimal" placeholder="0">`, 'f-adv')}
        ${field('Paid by', html`<select id="f-advm" name="advance_method">${['UPI', 'Cash', 'Card', 'Bank transfer'].map(x => html`<option>${x}</option>`)}</select>`, 'f-advm')}</div>`}
      ${editing ? field('Status', html`<select id="f-status" name="status">${['Confirmed', 'Completed', 'Cancelled'].map(s => html`<option ${s === o.status ? raw('selected') : ''}>${s}</option>`)}</select>`, 'f-status') : ''}
      ${field('Notes', html`<textarea id="f-notes" name="notes" maxlength="2000">${o.notes}</textarea>`, 'f-notes')}`,
    onSubmit: async (form, { close, showError }) => {
      const items = rows.map(r => ({ service_id: r.service_id, name: r.name.trim(), price: r.price, qty: r.qty }));
      if (!items.length || items.some(i => !i.name || !Number.isFinite(i.price) || !Number.isInteger(i.qty) || i.qty < 1)) {
        throw new ApiError('Add at least one service with a name, price and quantity.');
      }
      const discount = toPaise(val(form, 'discount') || '0');
      if (!Number.isFinite(discount)) throw new ApiError('Enter a valid discount.');
      const payload = {
        client_name: val(form, 'client_name'), client_phone: val(form, 'client_phone'), date: val(form, 'date'), time: val(form, 'time'),
        duration_min: Number(val(form, 'duration_min')), venue: val(form, 'venue'), notes: val(form, 'notes'), discount, items,
        ...(editing ? { status: val(form, 'status') } : {}),
      };
      const send = extra => editing ? api('/orders/' + order.id, { method: 'PUT', body: { ...payload, ...extra } }) : api('/orders', { method: 'POST', body: { ...payload, ...extra } });
      let result;
      try { result = await send({}); }
      catch (error) {
        const c = error.data?.conflict;
        if (!c) throw error;
        if (c.blocked) { if (!confirm('You marked this day as not available' + (c.note ? ` (${c.note})` : '') + '. Save anyway?')) return; }
        else if (!confirm(`This overlaps ${c.client_name} at ${fmtTime(c.time)} (${durationLabel(c.duration_min)}). Save anyway?`)) return;
        result = await send({ allowConflict: true });
      }
      state.clients = null;
      let paid = 0;
      if (!editing) {
        const advance = toPaise(val(form, 'advance') || '0');
        const total = items.reduce((sum, i) => sum + i.price * i.qty, 0) - discount;
        if (advance > 0) {
          if (advance > total) { close(); go('#/orders/' + result.id); return toast('Order saved. The advance was more than the total, so add it by hand.', true); }
          await api('/orders/' + result.id + '/payments', { method: 'POST', body: { amount: advance, method: val(form, 'advance_method'), date: todayIST(), note: 'Advance' } });
          paid = advance;
        }
        close(); go('#/orders/' + result.id);
        return offerConfirmation({ ...payload, items, total, paid }, result.id);
      }
      close(); toast('Order updated'); route();
    },
  });

  const { form } = sheet;
  const totalEl = $('#total', form);
  const recompute = () => {
    const sub = rows.reduce((s, r) => s + (Number.isFinite(r.price) ? r.price : 0) * (Number.isInteger(r.qty) ? r.qty : 0), 0);
    const d = toPaise(val(form, 'discount') || '0');
    totalEl.textContent = inr(Math.max(0, sub - (Number.isFinite(d) ? d : 0)));
  };
  const repaint = () => { $('#rows', form).innerHTML = rowsHtml().s; recompute(); };
  recompute();

  $('#add-service', form).addEventListener('change', e => {
    const v = e.target.value;
    e.target.value = '';
    if (!v) return;
    if (v === 'custom') rows.push({ service_id: null, name: '', price: 0, qty: 1, duration: 0 });
    else {
      const s = services.find(x => x.id === v);
      const existing = rows.find(r => r.service_id === v);
      if (existing) existing.qty += 1;
      else rows.push({ service_id: s.id, name: s.name, price: s.price, qty: 1, duration: s.duration_min });
      if (!durationTouched) {
        const total = rows.reduce((sum, r) => sum + r.duration * (Number.isInteger(r.qty) ? r.qty : 1), 0);
        if (total >= 5) {
          const sel = $('#f-duration', form);
          if (![...sel.options].some(opt => Number(opt.value) === total)) sel.add(new Option(durationLabel(total), total));
          sel.value = String(total);
        }
      }
    }
    repaint();
    if (v === 'custom') $(`#r-name-${rows.length - 1}`, form)?.focus();
  });
  $('#f-duration', form).addEventListener('change', () => { durationTouched = true; });
  form.addEventListener('input', e => {
    const rowEl = e.target.closest('[data-row]');
    if (rowEl) {
      const r = rows[Number(rowEl.dataset.row)];
      const f = e.target.dataset.f;
      if (f === 'name') r.name = e.target.value;
      if (f === 'price') r.price = toPaise(e.target.value);
      if (f === 'qty') r.qty = Number(e.target.value);
    }
    if (e.target.name === 'client_name' && !editing) {
      const c = clients.find(x => x.name.toLowerCase() === e.target.value.trim().toLowerCase());
      const phone = $('#f-phone', form);
      if (c && !phone.value) phone.value = c.phone;
    }
    recompute();
  });
  form.addEventListener('click', e => {
    const rm = e.target.closest('[data-remove]');
    if (rm) { rows.splice(Number(rm.dataset.remove), 1); repaint(); }
  });
}

async function viewCalendar(id, query) {
  const params = new URLSearchParams(query);
  const today = todayIST();
  const month = /^20\d{2}-(0[1-9]|1[0-2])$/.test(params.get('m') ?? '') ? params.get('m') : today.slice(0, 7);
  const selected = params.get('d')?.startsWith(month) ? params.get('d') : (today.startsWith(month) ? today : month + '-01');
  shell({ title: 'Calendar', nav: 'calendar', fab: selected, body: skeleton(3) });
  const first = new Date(month + '-01T00:00:00Z');
  const daysIn = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const { orders } = await api(`/orders?from=${month}-01&to=${month}-${String(daysIn).padStart(2, '0')}&limit=200`);
  if (id !== renderId) return;
  const live = orders.filter(o => o.status !== 'Cancelled');
  const counts = {};
  live.forEach(o => { counts[o.date] = (counts[o.date] ?? 0) + 1; });
  const shift = n => { const d = new Date(first); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
  const dayOrders = orders.filter(o => o.date === selected);
  shell({
    title: 'Calendar', nav: 'calendar', fab: selected,
    body: html`
      <div class="cal-head"><button class="icon-btn" data-go="#/calendar?m=${shift(-1)}" aria-label="Previous month">${icon.back}</button>
        <h2>${fmtDate(month + '-01', { month: 'long', year: 'numeric' })}</h2>
        <button class="icon-btn" data-go="#/calendar?m=${shift(1)}" aria-label="Next month">${icon.chev}</button></div>
      <div class="cal" role="grid">
        ${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(d => html`<div class="dow">${d}</div>`)}
        ${Array.from({ length: first.getUTCDay() }, () => html`<div class="pad"></div>`)}
        ${Array.from({ length: daysIn }, (_, i) => {
          const d = `${month}-${String(i + 1).padStart(2, '0')}`;
          return html`<button class="day ${d === today ? 'today' : ''}" data-go="#/calendar?m=${month}&d=${d}" aria-pressed="${d === selected}" aria-label="${fmtDate(d)}${counts[d] ? ', ' + counts[d] + ' orders' : ''}">${i + 1}<span class="dots">${raw('<i></i>'.repeat(Math.min(counts[d] ?? 0, 3)))}</span></button>`;
        })}
      </div>
      <div class="section-title"><h2>${dayLabel(selected)}</h2></div>
      ${dayOrders.length ? html`<div class="rows">${dayOrders.map(o => orderCard(o))}</div>` : html`<div class="empty"><b>A free day</b><span>Nothing booked on ${fmtDate(selected)}.</span></div>`}`,
  });
}

async function viewClients(id, query) {
  const q = new URLSearchParams(query).get('q') ?? '';
  shell({ title: 'Clients', nav: 'clients', fab: true, body: html`<input type="search" id="client-search" placeholder="Search clients" value="${q}" aria-label="Search clients"><div id="client-list">${skeleton(4)}</div>` });
  if (refocus === 'client-search') { const el = $('#client-search'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); refocus = null; }
  const { clients } = await api('/clients' + (q ? '?q=' + encodeURIComponent(q) : ''));
  if (id !== renderId) return;
  $('#client-list').innerHTML = (clients.length ? html`<div class="list">${clients.map(c => html`
    <a class="item" href="#/clients/${c.id}"><div class="grow"><b>${c.name}</b><div class="muted small">${c.phone || 'No phone'} · ${c.orders} order${c.orders === 1 ? '' : 's'}</div></div>
      ${c.balance > 0 ? html`<span class="badge due">${inr(c.balance)} due</span>` : ''}</a>`)}</div>`
    : html`<div class="empty"><b>${q ? 'No clients match.' : 'No clients yet.'}</b><span>Clients are added automatically when you save an order.</span></div>`).s;
  let timer;
  $('#client-search').addEventListener('input', e => {
    clearTimeout(timer);
    timer = setTimeout(() => { history.replaceState(null, '', '#/clients' + (e.target.value.trim() ? '?q=' + encodeURIComponent(e.target.value.trim()) : '')); refocus = 'client-search'; route(); }, 350);
  });
}

async function viewClient(id, clientId) {
  shell({ title: 'Client', back: '#/clients', body: skeleton(3) });
  const [{ clients }, { orders }] = await Promise.all([api('/clients'), api(`/orders?client_id=${clientId}&sort=desc&limit=100`)]);
  if (id !== renderId) return;
  const c = clients.find(x => x.id === clientId);
  if (!c) return go('#/clients');
  shell({
    title: c.name, back: '#/clients',
    action: html`<button class="icon-btn" data-edit-client aria-label="Edit client">${raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>')}</button>`,
    body: html`
      <div class="card stack">
        <dl class="kv"><dt>Phone</dt><dd>${c.phone || '—'}</dd><dt>Orders</dt><dd>${c.orders}</dd><dt>Balance due</dt><dd>${inr(Math.max(0, c.balance))}</dd></dl>
        ${c.notes ? html`<p class="muted">${c.notes}</p>` : ''}
        <div class="actions">${c.phone ? html`<a class="btn small" href="tel:${c.phone}">${icon.phone} Call</a>
          <a class="btn small" target="_blank" rel="noopener" href="https://wa.me/${phoneDigits(c.phone)}">${icon.chat} WhatsApp</a>` : ''}
          <button class="btn small primary" data-new-order="">${icon.plus} New order</button></div>
      </div>
      <div class="section-title"><h2>History</h2></div>
      ${orders.length ? html`<div class="rows">${orders.map(o => orderCard(o, { showDate: true }))}</div>` : html`<div class="empty"><b>No orders yet</b></div>`}`,
  });
  app.onclick = e => {
    if (e.target.closest('[data-new-order]')) { e.stopPropagation(); orderForm({ prefill: { client_name: c.name, client_phone: c.phone } }); return; }
    if (!e.target.closest('[data-edit-client]')) return;
    openSheet({
      title: 'Edit client',
      body: html`${field('Name', html`<input id="c-name" name="name" required maxlength="100" value="${c.name}">`, 'c-name')}
        ${field('Phone', html`<input id="c-phone" name="phone" type="tel" maxlength="30" value="${c.phone}">`, 'c-phone')}
        ${field('Notes', html`<textarea id="c-notes" name="notes" maxlength="2000">${c.notes}</textarea>`, 'c-notes')}`,
      onSubmit: async (form, { close }) => {
        await api('/clients/' + c.id, { method: 'PUT', body: { name: val(form, 'name'), phone: val(form, 'phone'), notes: val(form, 'notes') } });
        state.clients = null; close(); toast('Client saved'); route();
      },
    });
  };
}

let installPrompt;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });

function viewMore() {
  const u = state.user;
  const link = (href, ic, label, sub) => html`<a class="item" href="${href}">${ic}<div class="grow"><b>${label}</b>${sub ? html`<div class="muted small">${sub}</div>` : ''}</div>${chevEnd}</a>`;
  shell({
    title: 'More', nav: 'more',
    body: html`
      <div class="card"><b>${u.name || 'Your account'}</b><div class="muted">${u.business_name || ''}</div><div class="muted small">${u.email}</div></div>
      <div class="list">
        ${link('#/catalog', icon.tag, 'Services & prices', 'Your catalog')}
        ${link('#/reports', icon.chart, 'Reports', 'Earnings by month')}
        ${link('#/profile', icon.user, 'Profile & settings')}
        ${u.is_admin ? link('#/admin', icon.shield, 'Manage users', 'Add or disable MUA accounts') : ''}
        <a class="item" href="/api/export" download>${icon.download}<div class="grow"><b>Export orders</b><div class="muted small">Download as CSV (Excel)</div></div></a>
        ${installPrompt ? html`<button class="item" data-install>${icon.install}<div class="grow"><b>Install app</b><div class="muted small">Add to your home screen</div></div></button>` : ''}
        <button class="item" data-logout>${icon.logout}<div class="grow"><b>Sign out</b></div></button>
      </div>
      <p class="muted small right">iPhone: tap Share → “Add to Home Screen” to install.</p>`,
  });
  app.onclick = async e => {
    if (e.target.closest('[data-install]')) { installPrompt.prompt(); installPrompt = null; route(); }
    if (e.target.closest('[data-logout]')) await logout();
  };
}

async function viewCatalog(id) {
  shell({ title: 'Services', back: '#/more', body: skeleton(3) });
  const services = await loadServices(true);
  if (id !== renderId) return;
  const cats = [...new Set(services.map(s => s.category))];
  shell({
    title: 'Catalog', back: '#/more',
    action: html`<button class="btn small primary" data-service="">${icon.plus} Add</button>`,
    body: html`<div class="page-head"><div><h2>Catalog</h2><p>Manage the items and prices available for orders.</p></div>
      <button class="btn primary" data-service="">${icon.plus} Add item</button></div>${services.length ? html`${cats.map(c => html`<h3 class="cat-title">${c}</h3><div class="svc-grid">${services.filter(s => s.category === c).map(s => html`
      <div class="svc"><h3>${s.name}${s.active ? '' : html` <span class="badge Cancelled">Hidden</span>`}</h3>
        <div class="price">${inr(s.price)}</div><div class="muted small">${durationLabel(s.duration_min)}</div>
        <button class="btn small" data-service="${s.id}">Edit item</button></div>`)}</div>`)}`
      : html`<div class="empty"><b>Add the services you offer</b><span>Bridal makeup, party makeup, hairstyling… with prices, so orders take seconds.</span><button class="btn primary" data-service="">${icon.plus} Add a service</button></div>`}`,
  });
  app.onclick = e => {
    const el = e.target.closest('[data-service]');
    if (!el) return;
    const s = services.find(x => x.id === el.dataset.service);
    openSheet({
      title: s ? 'Edit service' : 'New service',
      body: html`
        <datalist id="cat-list">${cats.map(c => html`<option value="${c}"></option>`)}</datalist>
        ${field('Name', html`<input id="s-name" name="name" required maxlength="120" value="${s?.name ?? ''}">`, 's-name')}
        ${field('Category', html`<input id="s-cat" name="category" list="cat-list" maxlength="60" placeholder="e.g. Bridal" value="${s?.category ?? ''}">`, 's-cat')}
        <div class="grid2">
          ${field('Price (₹)', html`<input id="s-price" name="price" inputmode="decimal" required value="${s ? toRupees(s.price) : ''}">`, 's-price')}
          ${field('Duration (min)', html`<input id="s-dur" name="duration_min" inputmode="numeric" required value="${s?.duration_min ?? 60}">`, 's-dur')}
        </div>
        ${field('Details', html`<textarea id="s-details" name="details" maxlength="2000">${s?.details ?? ''}</textarea>`, 's-details')}
        ${s ? html`<label class="row"><input type="checkbox" name="active" ${s.active ? raw('checked') : ''}> Show in new orders</label>` : ''}`,
      onSubmit: async (form, { close }) => {
        const price = toPaise(val(form, 'price'));
        if (!Number.isFinite(price)) throw new ApiError('Enter a valid price.');
        const body = { name: val(form, 'name'), category: val(form, 'category'), price, duration_min: Number(val(form, 'duration_min')), details: val(form, 'details'), ...(s ? { active: form.elements.active.checked } : {}) };
        await api(s ? '/services/' + s.id : '/services', { method: s ? 'PUT' : 'POST', body });
        state.services = null; close(); toast('Service saved'); route();
      },
    });
  };
}

async function viewReports(id, query) {
  const month = new URLSearchParams(query).get('m') || todayIST().slice(0, 7);
  shell({ title: 'Reports', nav: 'reports', back: '#/more', body: skeleton(3) });
  const s = await api('/summary?month=' + month);
  if (id !== renderId) return;
  const peak = Math.max(1, ...s.trend.flatMap(t => [t.received, t.booked]));
  const topPeak = Math.max(1, ...s.top.map(t => t.revenue));
  const avg = s.stats.orders ? Math.round(s.stats.revenue / s.stats.orders) : 0;
  shell({
    title: 'Reports', nav: 'reports', back: '#/more',
    body: html`
      <div class="page-head"><div><h2>Reports</h2><p>How your business is doing, month by month.</p></div>
        <a class="btn" href="/api/export" download>${icon.download} Export all orders</a></div>
      <div class="field narrow"><label for="r-month">Month</label><input id="r-month" type="month" value="${month}" max="2099-12" min="2000-01"></div>
      <div class="stats">${[
        [icon.orders, '', 'Orders', s.stats.orders], [icon.tag, '', 'Booked value', inr(s.stats.revenue)],
        [icon.chart, '', 'Average order', inr(avg)], [icon.download, 'ok', 'Received', inr(s.stats.received)],
        [icon.clients, 'due', 'To collect', inr(s.stats.due)],
      ].map(([ic, tone, label, value]) => html`<div class="stat"><span class="ic ${tone}">${ic}</span><span>${label}</span><b>${value}</b></div>`)}</div>
      <div class="cols">
        <section class="panel"><h2 class="panel-title always">Last six months</h2>
          <div class="trend-2">${s.trend.map(t => html`
            <div><div class="row between small"><b>${fmtDate(t.month + '-01', { month: 'long', year: 'numeric' })}</b><span class="muted">${t.received ? inr(t.received) + ' received' : 'No payments'}</span></div>
              <div class="bar thin"><i data-w="${Math.round(t.booked / peak * 100)}"></i></div>
              <div class="bar thin rec"><i data-w="${Math.round(t.received / peak * 100)}"></i></div>
              <div class="muted small">Booked ${inr(t.booked)}</div></div>`)}</div></section>
        <section class="panel"><h2 class="panel-title always">Top services in ${fmtDate(month + '-01', { month: 'long' })}</h2>
          ${s.top.length ? html`<div class="trend-2">${s.top.map(t => html`
            <div><div class="row between"><span>${t.name} <span class="muted">× ${t.count}</span></span><b>${inr(t.revenue)}</b></div>
              <div class="bar thin"><i data-w="${Math.round(t.revenue / topPeak * 100)}"></i></div></div>`)}</div>`
            : html`<div class="empty"><b>No orders in this month</b></div>`}</section>
      </div>
      <p class="muted small">Received counts payments dated in the month. Booked value counts orders scheduled in the month, excluding cancelled ones.</p>`,
  });
  $('#r-month').addEventListener('change', e => { if (e.target.value) go('#/reports?m=' + e.target.value); });
}

function viewProfile() {
  const u = state.user;
  shell({
    title: 'Profile', back: '#/more',
    body: html`<form class="stack" id="profile-form" novalidate>
      ${field('Your name', html`<input id="p-name" name="name" maxlength="100" value="${u.name}">`, 'p-name')}
      ${field('Business name', html`<input id="p-biz" name="business_name" maxlength="120" value="${u.business_name}">`, 'p-biz')}
      ${field('Phone', html`<input id="p-phone" name="phone" type="tel" maxlength="30" value="${u.phone}">`, 'p-phone')}
      ${field('UPI ID (shown in your WhatsApp messages)', html`<input id="p-upi" name="upi_id" maxlength="80" autocapitalize="none" placeholder="yourname@bank" value="${u.upi_id}">`, 'p-upi')}
      ${field('Monthly earnings goal (₹, optional)', html`<input id="p-goal" name="monthly_goal" inputmode="decimal" value="${u.monthly_goal ? toRupees(u.monthly_goal) : ''}">`, 'p-goal')}
      ${field('Travel buffer between orders (minutes)', html`<input id="p-buf" name="buffer_min" inputmode="numeric" value="${u.buffer_min}">`, 'p-buf')}
      <p class="muted small">Used to warn you when two orders are too close together.</p>
      <div class="error hidden" id="p-error" role="alert"></div>
      <button class="btn primary block" type="submit">Save</button>
      <button class="btn block" type="button" data-change-password>${icon.lock} Change password</button></form>`,
  });
  $('#profile-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    try {
      const { user } = await api('/me', { method: 'POST', body: { name: val(f, 'name'), business_name: val(f, 'business_name'), phone: val(f, 'phone'), buffer_min: Number(val(f, 'buffer_min')), upi_id: val(f, 'upi_id'), monthly_goal: toPaise(val(f, 'monthly_goal') || '0') } });
      state.user = user; toast('Profile saved'); $('#p-error').classList.add('hidden');
    } catch (error) { const el = $('#p-error'); el.textContent = errMsg(error); el.classList.remove('hidden'); }
  });
  app.onclick = e => { if (e.target.closest('[data-change-password]')) passwordSheet(); };
}

function passwordSheet() {
  openSheet({
    title: 'Change password',
    body: html`${field('Current password', html`<input id="pw-cur" name="current" type="password" autocomplete="current-password" required>`, 'pw-cur')}
      ${field('New password (8+ characters)', html`<input id="pw-new" name="next" type="password" autocomplete="new-password" minlength="8" required>`, 'pw-new')}
      ${field('Repeat new password', html`<input id="pw-rep" name="repeat" type="password" autocomplete="new-password" required>`, 'pw-rep')}`,
    onSubmit: async (form, { close }) => {
      if (val(form, 'next') !== form.elements.repeat.value.trim()) throw new ApiError('The new passwords do not match.');
      await api('/auth/password', { method: 'POST', body: { current: form.elements.current.value, next: form.elements.next.value } });
      close(); toast('Password changed');
    },
  });
}

async function viewAdmin(id) {
  shell({ title: 'Manage users', back: '#/more', body: skeleton(3) });
  const { users } = await api('/admin/users');
  if (id !== renderId) return;
  shell({
    title: 'Manage users', back: '#/more',
    action: html`<button class="btn small primary" data-new-user>${icon.plus} Add</button>`,
    body: html`<div class="list">${users.map(u => html`
      <div class="stack"><div class="row"><div class="grow"><b>${u.name || u.email}</b> ${u.is_admin ? html`<span class="badge">Admin</span>` : ''} ${u.active ? '' : html`<span class="badge Cancelled">Disabled</span>`}
        <div class="muted small">${u.email} · ${u.orders} order${u.orders === 1 ? '' : 's'}</div>${u.business_name ? html`<div class="muted small">${u.business_name}</div>` : ''}</div></div>
        <div class="actions"><button class="btn small" data-reset="${u.id}" data-email="${u.email}">Reset password</button>
        ${u.id === state.user.id ? '' : html`<button class="btn small ${u.active ? 'danger' : ''}" data-active="${u.id}" data-to="${!u.active}">${u.active ? 'Disable' : 'Enable'}</button>`}</div></div>`)}</div>
      <p class="muted small">Share the temporary password with the MUA yourself. They must change it when they first sign in.</p>`,
  });
  const showCreds = (email, pw, title) => openSheet({
    title, cancel: 'Done',
    body: html`<p>Send these sign-in details to <b>${email}</b>:</p><div class="copybox">${pw}</div>
      <p class="muted small">Sign in at ${location.origin} — shown only once. They will be asked to choose a new password.</p>
      <a class="btn block" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`Your Order Management login:\n${location.origin}\nEmail: ${email}\nTemporary password: ${pw}\n(You will be asked to set a new password.)`)}">${icon.chat} Share via WhatsApp</a>`,
  });
  app.onclick = async e => {
    if (e.target.closest('[data-new-user]')) {
      openSheet({
        title: 'Add MUA account', submit: 'Create account',
        body: html`${field('Email (their sign-in)', html`<input id="u-email" name="email" type="email" required autocapitalize="off" maxlength="200">`, 'u-email')}
          ${field('Name', html`<input id="u-name" name="name" maxlength="100">`, 'u-name')}
          ${field('Business name', html`<input id="u-biz" name="business_name" maxlength="120">`, 'u-biz')}`,
        onSubmit: async (form, { close }) => {
          const r = await api('/admin/users', { method: 'POST', body: { email: val(form, 'email'), name: val(form, 'name'), business_name: val(form, 'business_name') } });
          close(); showCreds(r.user.email, r.tempPassword, 'Account created'); route();
        },
      });
    }
    const reset = e.target.closest('[data-reset]');
    if (reset && confirm('Reset this password? They will be signed out.')) {
      try { const r = await api(`/admin/${reset.dataset.reset}/reset`, { method: 'POST', body: {} }); showCreds(reset.dataset.email, r.tempPassword, 'Password reset'); }
      catch (error) { toast(errMsg(error), true); }
    }
    const act = e.target.closest('[data-active]');
    if (act && (act.dataset.to === 'true' || confirm('Disable this account? They will be signed out.'))) {
      try { await api(`/admin/${act.dataset.active}/active`, { method: 'POST', body: { active: act.dataset.to === 'true' } }); route(); }
      catch (error) { toast(errMsg(error), true); }
    }
  };
}

// ---------- auth screens ----------
function viewLogin(message = '') {
  state.user = null; state.services = null; state.clients = null;
  app.onclick = null;
  app.innerHTML = html`
    <main class="auth"><img class="logo" src="/icons/icon-192.png" alt="" width="72" height="72">
      <div><h1>Welcome back</h1><p class="muted">Sign in to manage your orders.</p></div>
      <form class="stack" id="login-form" novalidate>
        ${message ? html`<div class="notice">${message}</div>` : ''}
        ${field('Email', html`<input id="l-email" name="email" type="email" autocomplete="username" inputmode="email" autocapitalize="off" required>`, 'l-email')}
        ${field('Password', html`<input id="l-pass" name="password" type="password" autocomplete="current-password" required>`, 'l-pass')}
        <div class="error hidden" id="l-error" role="alert"></div>
        <button class="btn primary block" type="submit">Sign in</button>
      </form>
      <p class="muted small">Accounts are created by your administrator. Forgot your password? Ask them to reset it.</p></main>`.s;
  $('#login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, btn = $('button', f), err = $('#l-error');
    btn.disabled = true; err.classList.add('hidden');
    try {
      const { user } = await api('/auth/login', { method: 'POST', body: { email: val(f, 'email'), password: f.elements.password.value } });
      state.user = user;
      user.must_change_password ? viewForcePassword() : route();
    } catch (error) { err.textContent = errMsg(error); err.classList.remove('hidden'); btn.disabled = false; }
  });
}

function viewForcePassword() {
  app.onclick = null;
  app.innerHTML = html`
    <main class="auth"><div><h1>Set a new password</h1><p class="muted">Your account uses a temporary password. Choose your own to continue.</p></div>
      <form class="stack" id="pw-form" novalidate>
        ${field('Temporary password', html`<input id="f-cur" name="current" type="password" autocomplete="current-password" required>`, 'f-cur')}
        ${field('New password (8+ characters)', html`<input id="f-new" name="next" type="password" autocomplete="new-password" minlength="8" required>`, 'f-new')}
        ${field('Repeat new password', html`<input id="f-rep" name="repeat" type="password" autocomplete="new-password" required>`, 'f-rep')}
        <div class="error hidden" id="pw-error" role="alert"></div>
        <button class="btn primary block" type="submit">Save and continue</button>
        <button class="btn block" type="button" id="pw-out">Sign out</button></form></main>`.s;
  $('#pw-out').addEventListener('click', logout);
  $('#pw-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, err = $('#pw-error');
    try {
      if (f.elements.next.value !== f.elements.repeat.value) throw new ApiError('The new passwords do not match.');
      await api('/auth/password', { method: 'POST', body: { current: f.elements.current.value, next: f.elements.next.value } });
      state.user = (await api('/me')).user;
      go('#/today');
    } catch (error) { err.textContent = errMsg(error); err.classList.remove('hidden'); }
  });
}

async function logout() {
  try { await api('/auth/logout', { method: 'POST', body: {} }); } catch { /* already signed out */ }
  navigator.serviceWorker?.controller?.postMessage('clear-api-cache');
  history.replaceState(null, '', '#/');
  viewLogin();
}
hooks.onUnauthorized = () => { if (state.user) { navigator.serviceWorker?.controller?.postMessage('clear-api-cache'); viewLogin('Your session ended. Please sign in again.'); } };
hooks.onPasswordChange = () => viewForcePassword();

// ---------- router ----------
async function route() {
  const id = ++renderId;
  $('#sheet-root').innerHTML = ''; document.body.style.overflow = '';
  app.onclick = null;
  if (!state.user) {
    try { state.user = (await api('/me')).user; }
    catch (error) { if (error.status === 401) return viewLogin(); if (error.status !== 403) return fail(error); }
    if (!state.user) return;
  }
  if (state.user.must_change_password) return viewForcePassword();
  const [, path = 'today', arg] = location.hash.replace(/^#\/?/, '/').split('?')[0].split('/');
  const query = location.hash.split('?')[1] ?? '';
  try {
    if (path === 'today' || path === '') await viewToday(id, query);
    else if (path === 'orders' && arg) await viewOrder(id, arg);
    else if (path === 'orders') await viewOrders(id, query);
    else if (path === 'calendar') await viewCalendar(id, query);
    else if (path === 'clients' && arg) await viewClient(id, arg);
    else if (path === 'clients') await viewClients(id, query);
    else if (path === 'more') viewMore();
    else if (path === 'free') await viewFree(id, query);
    else if (path === 'collect') await viewCollect(id);
    else if (path === 'catalog') await viewCatalog(id);
    else if (path === 'reports') await viewReports(id, query);
    else if (path === 'profile') viewProfile();
    else if (path === 'admin' && state.user.is_admin) await viewAdmin(id);
    else go('#/today');
  } catch (error) { if (id === renderId && error.status !== 401 && error.data?.code !== 'PASSWORD_CHANGE_REQUIRED') fail(error); }
}
function fail(error) {
  shell({ title: 'Something went wrong', nav: 'today', body: html`<div class="empty"><b>${errMsg(error)}</b><button class="btn primary" data-retry>Try again</button></div>` });
}

// ---------- global events ----------
document.addEventListener('click', e => {
  if (e.target.closest('[data-retry]')) return route();
  const back = e.target.closest('[data-back]');
  if (back) return go(back.dataset.back);
  const nu = e.target.closest('[data-new-order]');
  if (nu) { const d = nu.dataset.newOrder; return orderForm({ prefill: d ? { date: d } : {} }); }
  const target = e.target.closest('[data-go]');
  if (target && !e.target.closest('a, button:not([data-go])')) go(target.dataset.go);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.matches?.('[data-go][role=link]')) go(e.target.dataset.go);
});
addEventListener('hashchange', route);
addEventListener('online', () => route());
addEventListener('offline', () => route());
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (state.user && Date.now() - hiddenAt > 120_000 && !$('#sheet-root').firstChild && !['more', 'profile'].includes(location.hash.split('/')[1])) route();
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
route();
