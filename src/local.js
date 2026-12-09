import { mkdirSync } from 'node:fs';
import { hashPassword } from './auth.js';
import { migrate, openDb } from './db.js';
import { createNodeServer } from './server.js';

// Optional: a `.env` file in the project folder (ignored by Git) can hold DATABASE_URL.
try { process.loadEnvFile('.env'); } catch { /* no .env file, use the embedded database */ }

const port = Number(process.env.PORT ?? 4173);
const url = process.env.DATABASE_URL?.trim();
const dataDir = process.env.LOCAL_DB_DIR ?? '.data/pglite';
if (!url) mkdirSync('.data', { recursive: true });

const db = await openDb({ url, dataDir });
const applied = await migrate(db);
if (applied.length) console.log('Applied migrations:', applied.join(', '));

// Development convenience only: seed a ready-to-use admin on an empty LOCAL database.
if (!url && (await db.query('SELECT 1 FROM users LIMIT 1')).rows.length === 0) {
  await db.query(
    'INSERT INTO users(email,name,business_name,password_hash,is_admin,must_change_password) VALUES ($1,$2,$3,$4,true,false)',
    ['admin@example.test', 'Admin', 'Demo Studio', await hashPassword('admin12345')]);
  console.log('Seeded local dev admin -> admin@example.test / admin12345');
}

createNodeServer(db).listen(port, '127.0.0.1', () => {
  console.log(`Order Management running at http://127.0.0.1:${port} (${url ? 'Postgres' : 'embedded local database'})`);
});
