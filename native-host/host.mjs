// Native Messaging host: lets the Chrome extension launch the Electron Desktop HUD silently.
import { spawn } from 'child_process';
import { existsSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const electronExe = resolve(root, 'node_modules', 'electron', 'dist', 'electron.exe');
const mainJs = resolve(root, 'desktop', 'main.cjs');

function send(obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  const len = Buffer.alloc(4);
  len.writeUInt32LE(body.length, 0);
  process.stdout.write(Buffer.concat([len, body]));
}

function readMessage() {
  return new Promise((res) => {
    let buf = Buffer.alloc(0);
    process.stdin.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (buf.length >= 4) {
        const need = buf.readUInt32LE(0);
        if (buf.length >= 4 + need) {
          res(JSON.parse(buf.slice(4, 4 + need).toString('utf8')));
        }
      }
    });
    process.stdin.on('end', () => res(null));
  });
}

const msg = await readMessage();
if (msg?.cmd === 'launch') {
  if (!existsSync(electronExe)) {
    send({ ok: false, error: 'electron.exe not found. Run pnpm install.' });
  } else {
    // Single-instance lock in main.cjs means a running HUD is just focused.
    const child = spawn(electronExe, [mainJs], { detached: true, stdio: 'ignore', windowsHide: false });
    child.unref();
    send({ ok: true });
  }
} else {
  send({ ok: false, error: 'unknown command' });
}
process.exit(0);
