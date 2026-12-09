// Generates the PWA icons with no dependencies: node scripts/make-icons.js
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = buf => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
};

// Rose gradient background with a white calendar and a tick. `pad` shrinks the mark for maskable icons.
// Drawn in unit coordinates (0..1 across the mark) and supersampled 3x3 for smooth edges.
const BODY = [255, 255, 255], HEAD = [107, 15, 58], TICK = [190, 24, 93];
const inBox = (x, y, x0, y0, x1, y1, r) => {
  const dx = Math.max(Math.abs(x - (x0 + x1) / 2) - ((x1 - x0) / 2 - r), 0);
  const dy = Math.max(Math.abs(y - (y0 + y1) / 2) - ((y1 - y0) / 2 - r), 0);
  return dx * dx + dy * dy <= r * r;
};
const nearSegment = (x, y, [ax, ay], [bx, by], w) => {
  const vx = bx - ax, vy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(x - (ax + t * vx), y - (ay + t * vy)) <= w / 2;
};
// Returns the colour of the mark at a point, or null when the point is background.
function mark(x, y) {
  if (inBox(x, y, 0.33, 0.14, 0.39, 0.34, 0.03) || inBox(x, y, 0.61, 0.14, 0.67, 0.34, 0.03)) return BODY; // binder rings
  if (!inBox(x, y, 0.16, 0.22, 0.84, 0.84, 0.08)) return null;
  if (nearSegment(x, y, [0.33, 0.57], [0.45, 0.69], 0.075) || nearSegment(x, y, [0.45, 0.69], [0.68, 0.45], 0.075)) return TICK;
  return y < 0.40 ? HEAD : BODY;
}

function icon(size, { pad = 0, rounded = true } = {}) {
  const px = Buffer.alloc(size * (size * 4 + 1));
  const c = size / 2, radius = size * 0.22;
  const inRound = (x, y) => {
    if (!rounded) return true;
    const dx = Math.max(Math.abs(x - c) - (c - radius), 0), dy = Math.max(Math.abs(y - c) - (c - radius), 0);
    return dx * dx + dy * dy <= radius * radius;
  };
  const span = size * (1 - 2 * pad), origin = size * pad;
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    px[row] = 0;
    for (let x = 0; x < size; x++) {
      const t = (x + y) / (2 * size);
      const bg = inRound(x, y) ? [Math.round(190 - 40 * t), 24, Math.round(93 - 10 * t)] : null;
      let r = 0, g = 0, bl = 0, hits = 0;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        const hit = mark((x + (i + 0.5) / 3 - origin) / span, (y + (j + 0.5) / 3 - origin) / span);
        if (hit) { r += hit[0]; g += hit[1]; bl += hit[2]; hits++; }
      }
      let rgba = bg ? [...bg, 255] : [0, 0, 0, 0];
      if (bg && hits) rgba = [0, 1, 2].map(k => Math.round(([r, g, bl][k] + bg[k] * (9 - hits)) / 9)).concat(255);
      px.set(rgba, row + 1 + x * 4);
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(px)), chunk('IEND', Buffer.alloc(0))]);
}

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon-192.png', icon(192));
writeFileSync('public/icons/icon-512.png', icon(512));
writeFileSync('public/icons/apple-touch-icon.png', icon(180, { rounded: false }));
writeFileSync('public/icons/maskable-512.png', icon(512, { pad: 0.1, rounded: false }));
console.log('Icons written to public/icons');
