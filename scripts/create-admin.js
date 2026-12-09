// Usage: DATABASE_URL=... node scripts/create-admin.js you@example.com [name]
// Creates (or promotes) an admin and prints a temporary password. You must change it at first login.
import { hashPassword, tempPassword } from '../src/auth.js';
import { migrate, openDb } from '../src/db.js';

const [email, name = 'Admin'] = process.argv.slice(2);
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Usage: node scripts/create-admin.js <email> [name]');
  process.exit(1);
}
const url = process.env.DATABASE_URL?.trim();
const db = await openDb({ url, dataDir: process.env.LOCAL_DB_DIR ?? '.data/pglite' });
await migrate(db);
const password = tempPassword();
const hash = await hashPassword(password);
const existing = await db.query('SELECT id FROM users WHERE lower(email)=lower($1)', [email]);
if (existing.rows[0]) {
  await db.query('UPDATE users SET is_admin=true, active=true, password_hash=$2, must_change_password=true WHERE id=$1', [existing.rows[0].id, hash]);
} else {
  await db.query('INSERT INTO users(email,name,password_hash,is_admin,must_change_password) VALUES ($1,$2,$3,true,true)', [email.toLowerCase(), name, hash]);
}
console.log(`Admin ready: ${email}\nTemporary password: ${password}\n(You will be asked to change it on first login.)`);
await db.close();
