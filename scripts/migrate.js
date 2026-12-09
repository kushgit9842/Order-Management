import { migrate, openDb } from '../src/db.js';

const url = process.env.DATABASE_URL?.trim();
if (!url) { console.error('Set DATABASE_URL to the Neon connection string first.'); process.exit(1); }
const db = await openDb({ url });
const applied = await migrate(db);
console.log(applied.length ? 'Applied: ' + applied.join(', ') : 'Database is up to date.');
await db.close();
