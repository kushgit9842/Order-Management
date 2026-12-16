// Landing page shown to visitors who are not signed in. Plain markup, no outside scripts.
import { ApiError, api, html, raw, $ } from './util.js';

const svg = d => raw(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`);
const ic = {
  wallet: svg('<path d="M3 7a2 2 0 0 1 2-2h12v4"/><path d="M3 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2z"/><circle cx="16.5" cy="14.5" r="1.2"/>'),
  plus: svg('<rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M12 8v8M8 12h8"/>'),
  calendar: svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M8.5 15.5l2.5 2.5 4.5-4.5"/>'),
  chart: svg('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  lock: svg('<rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'),
  key: svg('<circle cx="8" cy="14" r="4"/><path d="M11 11l9-9M16 6l3 3"/>'),
  phone: svg('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>'),
  download: svg('<path d="M12 3v12m0 0-4-4m4 4 4-4M5 17v3h14v-3"/>'),
  chat: svg('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>'),
  spark: svg('<path d="M11 3l1.9 5.6L18.5 10.5 12.9 12.4 11 18l-1.9-5.6L3.5 10.5l5.6-1.9z"/><path d="M19 15v5M16.5 17.5h5"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
};

const FEATURES = [
  [ic.wallet, 'Know who owes you', 'Every pending payment in one list, with a WhatsApp reminder in a single tap.'],
  [ic.plus, 'Add a booking in seconds', 'Client, services and advance. Returning clients fill in by themselves.'],
  [ic.calendar, 'Never miss a date', 'Bridal, party, engagement: every upcoming booking in one place.'],
  [ic.chart, 'See what you earn', 'Booked, received and still to collect, month by month.'],
];
const SHOTS = [
  ['/img/app-collect.jpg', 'To collect', 'See who owes you and remind them on WhatsApp.', 'The To collect list showing pending payments with a WhatsApp reminder button'],
  ['/img/app-new.jpg', 'New order', 'Add a booking in under a minute.', 'The New order form with client, date, venue and services'],
  ['/img/app-order.jpg', 'Order details', 'Services, advance and balance, always clear.', 'An order showing services, total and a fully paid payment bar'],
  ['/img/app-money.jpg', 'My money', 'Your earnings for every month at a glance.', 'The My money card with received, booked and to-collect amounts by month'],
];
const BUBBLES = ['Did she pay the advance?', 'Who still owes me, and how much?', 'Which day was that bridal booking?'];
const STEPS = [
  ['Get your invite', 'We create your private account.'],
  ['Add your services', 'Your services and prices, once.'],
  ['Start taking orders', 'Bookings and payments in one place.'],
];
const TRUST = [
  [ic.lock, 'Your data stays yours', 'Every artist sees only her own clients and orders.'],
  [ic.key, 'Safe sign-in', 'Passwords are stored encrypted, and you choose your own.'],
  [ic.phone, 'Works on any phone', 'Add it to your home screen on iPhone or Android.'],
  [ic.download, 'Take it with you', 'Export all your orders to Excel any time.'],
];
const FAQ = [
  ['How do I get an account?', 'Fill in the short form on this page. We will create your account and message you the sign-in details.'],
  ['Is it really free?', 'Yes. It is free to use, with no card needed.'],
  ['Is my clients’ information safe?', 'Yes. Your clients and orders are private to your account and no other artist can see them.'],
  ['Do I need to install anything?', 'No. It opens in your phone’s browser. You can add it to your home screen to use it like an app.'],
];

function ensureStyles() {
  if (document.getElementById('landing-css')) return;
  const link = document.createElement('link');
  link.id = 'landing-css'; link.rel = 'stylesheet'; link.href = '/landing.css';
  document.head.append(link);
}

export function viewLanding(root, { onSignIn }) {
  ensureStyles();
  const inviteBtn = () => html`<button class="btn primary" data-invite>${ic.chat}Get your free invite</button>`;
  document.title = 'Order Management for makeup artists';
  root.innerHTML = html`
    <div class="lp">
      <header class="lp-top"><div class="lp-wrap lp-top-in">
        <a class="lp-brand" href="#/" aria-label="Order Management"><img src="/icons/logo.svg" alt="" width="32" height="32"><span>Order Management</span></a>
        <button class="btn small" data-signin>Sign in</button>
      </div></header>

      <main>
        <section class="lp-hero"><div class="lp-wrap lp-hero-in">
          <div class="lp-copy">
            <p class="lp-pill">${ic.spark}Free for makeup artists</p>
            <h1>Bookings and payments, <em>as flawless as your makeup.</em></h1>
            <p class="lp-sub">Track every advance, see who still owes you, and remind clients on WhatsApp in one tap.</p>
            <div class="lp-cta">${inviteBtn()}<button class="btn" data-signin>Sign in</button></div>
            <ul class="lp-ticks"><li>${ic.check}Free to use</li><li>${ic.check}No card needed</li><li>${ic.check}Works on your phone</li></ul>
          </div>
          <div class="lp-visual">
            <div class="lp-phone"><img src="/img/app-collect.jpg" alt="The To collect list showing pending payments with a WhatsApp reminder button" width="520" height="1125" fetchpriority="high"></div>
            <div class="lp-phone lp-phone-2" aria-hidden="true"><img src="/img/app-overview.jpg" alt="" width="520" height="1125" loading="lazy"></div>
            <div class="lp-chip lp-chip-a" aria-hidden="true"><span class="lp-chip-ic ok">${ic.check}</span><span><b>Payment received</b><small>₹21,000 · Aarti Rastogi</small></span></div>
            <div class="lp-chip lp-chip-b" aria-hidden="true"><span class="lp-chip-ic wa">${ic.chat}</span><span><b>Reminder sent</b><small>on WhatsApp to Divya</small></span></div>
          </div>
        </div></section>

        <section class="lp-pain"><div class="lp-wrap lp-narrow">
          <h2>Sound familiar?</h2>
          <div class="lp-bubbles">${BUBBLES.map((b, n) => html`<p class="lp-bubble${n === 1 ? ' r' : ''}">${b}</p>`)}</div>
          <p class="lp-pain-end">Notebooks, WhatsApp chats and DMs make it easy to lose track. Keep it all in one place instead.</p>
        </div></section>

        <section class="lp-sec"><div class="lp-wrap">
          <h2>Everything you need, nothing you don’t</h2>
          <div class="lp-grid lp-grid-4">${FEATURES.map(([i, t, d]) => html`
            <article class="lp-card"><span class="lp-ic">${i}</span><h3>${t}</h3><p>${d}</p></article>`)}</div>
        </div></section>

        <section class="lp-sec lp-tint"><div class="lp-wrap">
          <h2>See it on your phone</h2>
          <div class="lp-gallery">${SHOTS.map(([src, t, d, alt]) => html`
            <figure class="lp-shot"><div class="lp-phone sm"><img src="${src}" alt="${alt}" width="440" height="952" loading="lazy"></div>
              <figcaption><b>${t}</b><span>${d}</span></figcaption></figure>`)}</div>
        </div></section>

        <section class="lp-sec"><div class="lp-wrap">
          <h2>Start in three steps</h2>
          <ol class="lp-steps">${STEPS.map(([t, d], n) => html`<li><span class="lp-num">${n + 1}</span><div><h3>${t}</h3><p>${d}</p></div></li>`)}</ol>
        </div></section>

        <section class="lp-sec lp-tint"><div class="lp-wrap">
          <h2>Private and simple</h2>
          <div class="lp-grid lp-grid-4">${TRUST.map(([i, t, d]) => html`
            <article class="lp-card flat"><span class="lp-ic">${i}</span><h3>${t}</h3><p>${d}</p></article>`)}</div>
        </div></section>

        <section class="lp-sec lp-rose" id="invite"><div class="lp-wrap lp-narrow">
          <h2>Get your free invite</h2>
          <div class="lp-formcard" id="invite-card">
            <p class="lp-formnote">Tell us a little about you. We will create your account and message you the sign-in details.</p>
            <form id="invite-form" class="lp-form" novalidate>
              <div class="field"><label for="i-name">Your name</label><input id="i-name" name="name" autocomplete="name" autocapitalize="words" maxlength="100" required></div>
              <div class="field"><label for="i-email">Email (your sign-in)</label><input id="i-email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" maxlength="200" required></div>
              <div class="field"><label for="i-phone">WhatsApp number <span class="muted">(optional)</span></label><input id="i-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="30"></div>
              <div class="field"><label for="i-services">Services you offer <span class="muted">(optional)</span></label><input id="i-services" name="services" maxlength="300" placeholder="e.g. Bridal, party, hairstyling"></div>
              <input class="lp-trap" name="company" tabindex="-1" autocomplete="off" aria-hidden="true">
              <div class="error hidden" id="invite-error" role="alert"></div>
              <button class="btn primary block" type="submit">Request my invite</button>
            </form>
          </div>
        </div></section>

        <section class="lp-sec"><div class="lp-wrap lp-narrow">
          <h2>Questions</h2>
          <div class="lp-faq">${FAQ.map(([q, a]) => html`<details><summary>${q}</summary><p>${a}</p></details>`)}</div>
        </div></section>

        <section class="lp-final"><div class="lp-wrap">
          <h2>Ready to know exactly who has paid?</h2>
          <div class="lp-cta center">${inviteBtn()}<button class="btn" data-signin>Sign in</button></div>
        </div></section>
      </main>

      <div class="lp-sticky" id="lp-sticky"><button class="btn primary block" data-invite>Get your free invite</button></div>

      <footer class="lp-foot"><div class="lp-wrap">
        <span>Order Management · Made for makeup artists</span><span>© ${new Date().getFullYear()}</span>
      </div></footer>
    </div>`.s;
  root.onclick = e => {
    if (e.target.closest('[data-signin]')) return onSignIn();
    if (e.target.closest('[data-invite]')) {
      $('#invite').scrollIntoView({ behavior: 'smooth', block: 'start' });
      setTimeout(() => $('#i-name')?.focus({ preventScroll: true }), 450);
    }
  };
  $('#invite-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, btn = $('button[type=submit]', f), err = $('#invite-error');
    err.classList.add('hidden');
    const name = f.elements.name.value.trim(), email = f.elements.email.value.trim();
    if (!name || !/^\S+@\S+\.\S+$/.test(email)) {
      err.textContent = !name ? 'Please enter your name.' : 'Please enter a valid email address.';
      err.classList.remove('hidden');
      return;
    }
    btn.disabled = true; btn.classList.add('loading');
    try {
      await api('/invite', { method: 'POST', body: { name, email, phone: f.elements.phone.value.trim(), services: f.elements.services.value.trim(), company: f.elements.company.value } });
      $('#invite-card').innerHTML = html`<div class="lp-thanks"><span class="lp-ic">${ic.chat}</span>
        <h3>Thank you, ${name.split(/\s+/)[0]}!</h3>
        <p>We have your request. We will message you soon with your sign-in details.</p></div>`.s;
    } catch (error) {
      err.textContent = error instanceof ApiError ? error.message : 'Something went wrong. Please try again.';
      err.classList.remove('hidden');
      btn.disabled = false; btn.classList.remove('loading');
    }
  });
  watchSticky();
  window.scrollTo(0, 0);
}

// Show the floating invite button once the top section has scrolled away,
// and hide it again while the form or the closing call to action is on screen.
let watcher;
function watchSticky() {
  watcher?.disconnect();
  const bar = $('#lp-sticky');
  if (!bar || !('IntersectionObserver' in window)) return;
  const seen = new Map();
  watcher = new IntersectionObserver(entries => {
    for (const e of entries) seen.set(e.target, e.isIntersecting);
    bar.classList.toggle('show', ![...seen.values()].some(Boolean));
  });
  const targets = [$('.lp-hero'), $('#invite'), $('.lp-final')];
  targets.forEach(el => { seen.set(el, true); watcher.observe(el); });
}
