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

// Rose gradient background with a white "order card" mark. `pad` shrinks the mark for maskable icons.
function icon(size, { pad = 0, rounded = true } = {}) {
  const px = Buffer.alloc(size * (size * 4 + 1));
  const c = size / 2, radius = size * 0.22;
  const inRound = (x, y) => {
    if (!rounded) return true;
    const dx = Math.max(Math.abs(x - c) - (c - radius), 0), dy = Math.max(Math.abs(y - c) - (c - radius), 0);
    return dx * dx + dy * dy <= radius * radius;
  };
  const s = size * (0.5 - pad), r2 = size * 0.06;
  const card = (x, y) => {
    const dx = Math.max(Math.abs(x - c) - (s * 0.72 - r2), 0), dy = Math.max(Math.abs(y - c) - (s - r2), 0);
    return dx * dx + dy * dy <= r2 * r2;
  };
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    px[row] = 0;
    for (let x = 0; x < size; x++) {
      const t = (x + y) / (2 * size);
      let rgba = inRound(x, y) ? [Math.round(190 - 40 * t), Math.round(24 + 0 * t), Math.round(93 - 10 * t), 255] : [0, 0, 0, 0];
      if (rgba[3] && card(x, y)) {
        rgba = [255, 255, 255, 255];
        const lineY = (y - (c - s)) / (2 * s), lineX = (x - (c - s * 0.72)) / (s * 1.44);
        const stripe = [0.25, 0.45, 0.65].some(p => Math.abs(lineY - p) < 0.035) && lineX > 0.15 && lineX < (lineY > 0.6 ? 0.55 : 0.85);
        if (stripe) rgba = [157, 23, 77, 255];
      }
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
