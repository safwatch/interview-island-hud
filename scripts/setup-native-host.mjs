// One-time setup: pin extension ID (manifest key), write native host manifest, register in HKCU.
import { execFileSync } from 'child_process';
import crypto from 'crypto';
import { readFileSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = resolve(root, 'public', 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

if (!manifest.key) {
  const { publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  manifest.key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
}
if (!manifest.permissions.includes('nativeMessaging')) manifest.permissions.push('nativeMessaging');
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

const der = Buffer.from(manifest.key, 'base64');
const hex = crypto.createHash('sha256').update(der).digest('hex').slice(0, 32);
const extId = [...hex].map((h) => String.fromCharCode(97 + parseInt(h, 16))).join('');

const hostDir = resolve(root, 'native-host');
const cmdPath = resolve(hostDir, 'launch.cmd');
writeFileSync(cmdPath, `@echo off\r\n"${process.execPath}" "${resolve(hostDir, 'host.mjs')}"\r\n`);

const hostName = 'com.interview_island.launcher';
const hostJsonPath = resolve(hostDir, `${hostName}.json`);
writeFileSync(
  hostJsonPath,
  JSON.stringify(
    {
      name: hostName,
      description: 'Launches the Interview Island Desktop HUD',
      path: cmdPath,
      type: 'stdio',
      allowed_origins: [`chrome-extension://${extId}/`],
    },
    null,
    2,
  ),
);

execFileSync('reg', [
  'add',
  `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${hostName}`,
  '/ve', '/t', 'REG_SZ', '/d', hostJsonPath, '/f',
]);

console.log(`Extension ID (pinned): ${extId}`);
console.log(`Native host registered: ${hostJsonPath}`);
