import { cpSync, existsSync, mkdirSync, writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const dist = resolve(root, 'dist');
const iconsDir = resolve(dist, 'icons');

// Generate crisp PNG icons programmatically (dark obsidian squircle with emerald/cyan island pill)
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) {
    c = (c >>> 8) ^ crcTable[(c ^ buf[i]) & 0xff];
  }
  return (c ^ -1) >>> 0;
}

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createIconPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.24;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      // Rounded square mask
      const dx = Math.max(Math.abs(x + 0.5 - cx) - (cx - r), 0);
      const dy = Math.max(Math.abs(y + 0.5 - cy) - (cy - r), 0);
      const dist = Math.hypot(dx, dy);

      if (dist > r) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      // Base dark obsidian gradient
      const t = y / size;
      let R = Math.round(13 + t * 8);
      let G = Math.round(16 + t * 10);
      let B = Math.round(25 + t * 14);
      let A = dist > r - 1 ? Math.round(255 * Math.max(0, r - dist)) : 255;

      // Top Dynamic Island pill shape
      const pillW = size * 0.62;
      const pillH = size * 0.22;
      const pillY = size * 0.34;
      const px = Math.abs(x + 0.5 - cx);
      const py = Math.abs(y + 0.5 - pillY);
      const pr = pillH / 2;
      const pdx = Math.max(px - (pillW / 2 - pr), 0);
      const pDist = Math.hypot(pdx, py);

      if (pDist <= pr) {
        // Emerald-cyan glow pill
        const gx = (x / size);
        R = Math.round(16 + gx * 22);
        G = Math.round(185 + gx * 35);
        B = Math.round(160 + gx * 75);
      }

      // Three subtle teleprompter text lines below the pill
      const lineSpecs = [
        { y: 0.60, w: 0.58 },
        { y: 0.72, w: 0.44 },
      ];
      for (const line of lineSpecs) {
        if (
          Math.abs(y + 0.5 - size * line.y) <= Math.max(1, size * 0.035) &&
          Math.abs(x + 0.5 - cx) <= (size * line.w) / 2
        ) {
          R = 226;
          G = 232;
          B = 240;
        }
      }

      raw[idx] = R;
      raw[idx + 1] = G;
      raw[idx + 2] = B;
      raw[idx + 3] = A;
    }
  }

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

if (!existsSync(iconsDir)) mkdirSync(iconsDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  writeFileSync(resolve(iconsDir, `icon${size}.png`), createIconPng(size));
}

// Copy manifest.json to dist
cpSync(resolve(root, 'public/manifest.json'), resolve(dist, 'manifest.json'));
console.log('✓ Postbuild complete: manifest.json + icons generated in dist/');
