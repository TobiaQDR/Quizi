// Lädt cloudflared und den Inno-Setup-Compiler in fester Version und prüft die SHA-256-Summen.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const INNO_VERSION = '6.7.3';
const INNO_SHA256 = 'f780898e402ff80612cc8d9fcb8c6e02932bd1cb4c900ffdaa31f9341cfb49f4';
const VERSION = '2026.12.2';
const SHA256 = '6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264';
const BASE = `https://github.com/cloudflare/cloudflared/releases/download/${VERSION}`;
const target = path.resolve('tools/cloudflared.exe');
const license = path.resolve('tools/cloudflared-LICENSE.txt');

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

async function download(url: string): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download fehlgeschlagen (${res.status}): ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

mkdirSync(path.dirname(target), { recursive: true });
if (existsSync(target) && sha(readFileSync(target)) === SHA256) {
  console.log('cloudflared ist aktuell.');
} else {
  console.log(`Lade cloudflared ${VERSION} ...`);
  const data = await download(`${BASE}/cloudflared-windows-amd64.exe`);
  if (sha(data) !== SHA256) throw new Error('Prüfsumme von cloudflared stimmt nicht. Abbruch.');
  writeFileSync(target + '.tmp', data);
  renameSync(target + '.tmp', target);
  console.log('cloudflared geladen und geprüft.');
}
if (!existsSync(license)) {
  writeFileSync(license, await download(`https://raw.githubusercontent.com/cloudflare/cloudflared/${VERSION}/LICENSE`));
}

const emoji = path.resolve('tools/fluent-emoji-LICENSE.txt');
if (!existsSync(emoji)) writeFileSync(emoji, await download('https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/LICENSE'));

// Inno Setup wird nur zum Bauen der Installationsdatei gebraucht. Das NuGet-Paket ist ein ZIP, das Windows' tar entpackt.
const inno = path.resolve('tools', `inno-${INNO_VERSION}`);
if (!existsSync(inno)) {
  console.log(`Lade Inno Setup ${INNO_VERSION} ...`);
  const data = await download(`https://api.nuget.org/v3-flatcontainer/tools.innosetup/${INNO_VERSION}/tools.innosetup.${INNO_VERSION}.nupkg`);
  if (sha(data) !== INNO_SHA256) throw new Error('Prüfsumme von Inno Setup stimmt nicht. Abbruch.');
  const temp = `${inno}.tmp`;
  rmSync(temp, { recursive: true, force: true });
  mkdirSync(temp);
  writeFileSync(path.join(temp, 'paket.zip'), data);
  execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', 'paket.zip', 'tools'], { cwd: temp });
  renameSync(path.join(temp, 'tools'), inno);
  rmSync(temp, { recursive: true, force: true });
}
