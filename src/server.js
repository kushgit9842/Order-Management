// Node HTTP wrapper: static files + /api. Used for local development (and any plain Node host).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json',
};
export const SECURITY_HEADERS = {
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'x-frame-options': 'DENY',
};

export function createNodeServer(db) {
  const app = createApp(db);
  return createServer(async (incoming, outgoing) => {
    try {
      const url = new URL(incoming.url, 'http://' + incoming.headers.host);
      if (url.pathname.startsWith('/api/')) {
        const hasBody = !['GET', 'HEAD'].includes(incoming.method);
        const request = new Request(url, {
          method: incoming.method, headers: incoming.headers,
          body: hasBody ? Readable.toWeb(incoming) : undefined, duplex: 'half',
        });
        const response = await app(request);
        outgoing.writeHead(response.status, Object.fromEntries(response.headers));
        outgoing.end(Buffer.from(await response.arrayBuffer()));
        return;
      }
      let path = normalize(decodeURIComponent(url.pathname));
      if (path === '/' || path === '\\') path = '/index.html';
      const file = resolve(join(PUBLIC, path));
      if (!file.startsWith(resolve(PUBLIC))) { outgoing.writeHead(403).end(); return; }
      let data;
      try { data = await readFile(file); } catch { outgoing.writeHead(404).end('Not found'); return; }
      outgoing.writeHead(200, {
        ...SECURITY_HEADERS, 'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-cache',
      });
      outgoing.end(data);
    } catch (error) {
      console.error(error);
      outgoing.writeHead(500).end('Server error');
    }
  });
}
