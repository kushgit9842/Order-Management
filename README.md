# Order Management

A free, mobile-first order management app for makeup artists (MUAs). Each artist signs in to their own private
workspace to manage orders, clients, services and payments. Accounts are invite-only: the administrator creates them.

**Stack (all free tier):** Node.js · Neon Postgres · Vercel · plain JavaScript PWA (no build step).

## Run locally

```sh
npm install
npm start
```

Open http://127.0.0.1:4173. Locally the app uses an embedded Postgres (PGlite) stored in `.data/`, so no database
setup is needed. On a fresh local database a dev admin is created: `admin@example.test` / `admin12345`.
(Use `PORT=4174 npm start` to pick another port.)

`npm test` runs the API tests, including checks that one user can never read another user's data.

## Deploy (Vercel + Neon)

1. **Neon:** create a project, copy the connection string (with `sslmode=require`).
2. **Create the tables and your admin account** from this folder:
   ```sh
   DATABASE_URL="postgresql://…" npm run migrate
   DATABASE_URL="postgresql://…" npm run create-admin -- you@example.com "Your Name"
   ```
   The admin command prints a temporary password; you change it at first sign-in.
3. **Vercel:** import this GitHub repo and add the environment variable `DATABASE_URL`. Deploy.
4. Sign in as admin → **More → Manage users** → **Add** to create each MUA's account. Send them the temporary
   password (a WhatsApp share button is included). They must choose their own password at first sign-in.

Re-run `npm run migrate` after pulling a release that adds files to `migrations/`.

## How it works

| Path | Purpose |
|---|---|
| `src/app.js` | The whole API (auth, orders, payments, clients, services, reports, admin) |
| `src/db.js` | Postgres access (Neon via `pg`, PGlite locally) and the migration runner |
| `src/auth.js` | scrypt password hashing, sessions, cookies |
| `api/index.js` | Vercel serverless entry point |
| `src/local.js`, `src/server.js` | Local dev server |
| `public/` | The app (mobile-first PWA) |
| `migrations/` | Versioned SQL schema |

**Security notes:** passwords are hashed with scrypt; sessions are random tokens stored hashed in the database
(HttpOnly, SameSite=Lax cookies); every query is scoped to the signed-in user; logins lock for 15 minutes after
5 failures; state-changing requests require a same-origin JSON request; a strict Content-Security-Policy is set.

Money is stored in paise, dates are IST.
