# Order Management for Makeup Artists

A **free**, mobile-first app that helps makeup artists (MUAs) run their bookings: orders, clients, services,
payments and what's still left to collect, all in one place. It installs on a phone like a normal app
and every artist gets their own private workspace.

![Demo of the app](docs/demo.gif)

**Live demo / your own copy:** deploy it in about 15 minutes for free (see [Deploy](#deploy-for-free-vercel--neon)).

---

## What it does

### Overview (home screen)
- Greeting with today's order count, plus a **summary** of the month: orders, total booking amount, revenue,
  upcoming, completed and amount still due. Switch between a month and **All time**.
- **To collect**: every order with money pending, with one-tap **WhatsApp payment reminder** (includes your UPI ID).
  Tap a row to open and edit the order. The list scrolls and has filters.
- **Upcoming**: confirmed orders coming up, with a scrollable list and filters.
- **My money** chart, top services, and a short getting-started checklist for new users.

### Orders
- Create an order in seconds: pick the client, date, services from your catalog, add notes, venue and an advance.
- Statuses: **Confirmed → Completed**, or **Cancelled** (can be reopened).
- Search by client or notes, filter by status, upcoming, past or unpaid, and pick a day on the mini calendar.
- Send the booking details to the client on **WhatsApp** with one tap.

### Payments
- Record part payments (UPI, cash, card, bank transfer) against any order.
- Paid, balance due and payment history are shown on every order. Delete a payment if you made a mistake.

### Clients
- Clients are created as you take orders and are suggested automatically next time, so you never retype a name.

### Catalog
- Your services and prices (up to 300), added or edited in a couple of taps. Saves instantly.

### Reports
- Pick a month or All time: orders, revenue, received, to collect, top services, and a six-month trend.
- Figures add up: **Booked = Received + To collect**.
- **Export all orders to CSV** (opens in Excel or Google Sheets).

### Built for phones
- Installable **PWA**: add it to your home screen, works full screen, and shows your last data if the connection drops.
- Loading bar and button spinners, automatic retry when the server is busy, and quick page opens.

### Accounts and admin
- **Invite-only.** There is no public signup. The administrator creates each artist's account by email.
- Admin screen (**More → Manage users**): add users, reset a password (a new temporary password is shown once, with a
  WhatsApp share button), enable or disable accounts.
- Each artist must choose their own password at first sign-in. Profile holds name, business name and UPI ID.
- Every artist sees only their own data.

---

## Deploy for free (Vercel + Neon)

You need free accounts on [GitHub](https://github.com), [Neon](https://neon.tech) and [Vercel](https://vercel.com).

1. **Fork or clone** this repository.
2. **Neon:** create a project (pick a region close to your users) and copy the connection string.
   Use the **pooled** connection (the host contains `-pooler`) and keep `sslmode=require`.
3. **Create the tables and your admin account** from the project folder:
   ```sh
   npm install
   DATABASE_URL="postgresql://…" npm run migrate
   DATABASE_URL="postgresql://…" npm run create-admin -- you@example.com "Your Name"
   ```
   The last command prints a temporary password. You change it at first sign-in.
   (On Windows PowerShell: `$env:DATABASE_URL="postgresql://…"` first, then run the commands.)
4. **Vercel:** import the GitHub repo and add the environment variable `DATABASE_URL`. Deploy.
   `vercel.json` already runs the API in Singapore (`sin1`); change the region to match your Neon database.
5. Open your site, sign in as admin, then **More → Manage users → Add** to create each artist's account and send
   them the temporary password.

After pulling a release that adds files to `migrations/`, run `npm run migrate` again.

### Tips
- Neon's free database sleeps when idle, so the first tap after a quiet period can be slow. A free pinger
  (for example cron-job.org calling `https://YOUR-SITE/api/health` every 4 minutes) keeps it awake.
- On iPhone: Share → **Add to Home Screen**. On Android/Chrome: **More → Install app**.

---

## Run locally

```sh
npm install
npm start
```

Open http://127.0.0.1:4173. Locally the app uses an embedded Postgres (PGlite) stored in `.data/`, so no database
setup is needed. On a fresh local database a dev admin is created: `admin@example.test` / `admin12345`.
Use `PORT=4174 npm start` to pick another port.

`npm test` runs the API tests, including checks that one user can never read another user's data.

---

## Tech and layout

Node.js 20+ · Neon Postgres · Vercel · plain JavaScript PWA (no framework, no build step).

| Path | Purpose |
|---|---|
| `src/app.js` | The whole API (auth, orders, payments, clients, services, reports, admin) |
| `src/db.js` | Postgres access (Neon via `pg`, PGlite locally) and the migration runner |
| `src/auth.js` | scrypt password hashing, sessions, cookies |
| `api/index.js` | Vercel serverless entry point |
| `src/local.js`, `src/server.js` | Local dev server |
| `public/` | The app (mobile-first PWA) |
| `migrations/` | Versioned SQL schema |
| `scripts/` | Migrate, create-admin and icon generator |

## Security

Passwords are hashed with scrypt. Sessions are random tokens stored hashed in the database (HttpOnly,
SameSite=Lax cookies). Every query is scoped to the signed-in user. Logins lock for 15 minutes after 5 failures.
State-changing requests must be same-origin JSON. A strict Content-Security-Policy is set.

Money is stored in paise and dates are in IST.
