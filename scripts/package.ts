// Baut release/Quizi-Setup.exe: eine Datei zum Weitergeben, doppelklicken, fertig.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Das Paket muss unter Windows (64 Bit) gebaut werden.');

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
const output = path.resolve('release');
const source = path.join(output, 'inhalt');
const target = path.join(output, 'Quizi-Setup.exe');
rmSync(source, { recursive: true, force: true });
mkdirSync(path.join(source, 'programm', 'lizenzen'), { recursive: true });

const add = (file: string, name: string) => cpSync(file, path.join(source, name), { recursive: true });
const addText = (text: string, name: string) => writeFileSync(path.join(source, name), text.replace(/\r?\n/g, '\r\n'));

for (const file of ['dist/server.cjs', 'dist/host/index.html', 'dist/player/index.html', 'tools/cloudflared.exe']) {
  if (!existsSync(file)) throw new Error(`${file} fehlt. Bitte "npm run package" verwenden.`);
}

const csc = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
execFileSync(csc, ['/nologo', '/target:winexe', '/platform:x64', '/optimize', '/reference:System.Windows.Forms.dll', '/win32icon:installer\\icon.ico', `/out:${path.join(source, 'Quizi.exe')}`, 'installer\\Start.cs'], { stdio: 'inherit' });
addText('\ufeff' + readFileSync('scripts/LIESMICH.txt', 'utf8'), 'LIESMICH.txt');
add(process.execPath, 'programm/node.exe');
add('tools/cloudflared.exe', 'programm/tools/cloudflared.exe');
add('dist', 'programm/dist');

// Lizenztexte aller gebündelten Pakete und Programme
const nodeLicense = await fetch(`https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`);
if (!nodeLicense.ok) throw new Error('Die Node-Lizenz konnte nicht geladen werden.');
addText(await nodeLicense.text(), 'programm/lizenzen/node.txt');
add('tools/cloudflared-LICENSE.txt', 'programm/lizenzen/cloudflared.txt');
add('tools/fluent-emoji-LICENSE.txt', 'programm/lizenzen/fluent-emoji.txt');
const packages: string[] = [];
for (const file of readdirSync('node_modules', { recursive: true, encoding: 'utf8' })) {
  if (!/^licen[cs]e([.-].*)?$/i.test(path.basename(file)) || !statSync(path.join('node_modules', file)).isFile()) continue;
  packages.push(`===== ${path.dirname(file).replaceAll('\\', '/')} =====\n\n${readFileSync(path.join('node_modules', file), 'utf8')}`);
}
addText(packages.sort().join('\n\n'), 'programm/lizenzen/pakete.txt');


const inno = readdirSync('tools').find((name) => /^inno-[\d.]+$/.test(name));
if (!inno) throw new Error('Inno Setup fehlt. Bitte "npm run package" verwenden.');
const compile = () => execFileSync(path.resolve('tools', inno, 'ISCC.exe'), ['/Q', `/DVersion=${version}`, `/DSource=${source}`, `/DOutput=${output}`, 'installer\\setup.iss'], { stdio: 'inherit' });
for (let attempt = 1; ; attempt++) {
  try {
    compile();
    break;
  } catch (e) {
    // Virenscanner halten die frische Datei manchmal kurz fest.
    if (attempt === 4) throw e;
    console.log('Neuer Versuch ...');
    await new Promise((r) => setTimeout(r, 3000));
  }
}
rmSync(source, { recursive: true, force: true });
console.log(`Fertig: ${target} (${Math.round(statSync(target).size / 1024 / 1024)} MB)`);
