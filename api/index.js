import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';

let app;

export default {
  async fetch(request) {
    try {
      if (!app) {
        const url = process.env.DATABASE_URL?.trim();
        if (!url) return Response.json({ error: 'The database is not configured.' }, { status: 503 });
        app = createApp(await openDb({ url }));
      }
      return await app(request);
    } catch (error) {
      console.error('Startup failure', error?.code ?? error?.name);
      app = undefined;
      return Response.json({ error: 'Could not reach the database. Please try again.' }, { status: 503 });
    }
  },
};
