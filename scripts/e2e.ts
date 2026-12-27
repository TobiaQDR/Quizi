// Durchlauf im echten Browser (Edge): erstellen, neu starten, in beiden Modi spielen.
// node scripts/e2e.ts <Ordner für Bildschirmfotos>
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, type Locator, type Page } from 'playwright-core';

const shots = path.resolve(process.argv[2] ?? 'release/e2e');
mkdirSync(shots, { recursive: true });
const PORT = 4200;
const HOST = `http://localhost:${PORT}`;
const dataDir = mkdtempSync(path.join(tmpdir(), 'quizi-e2e-'));
let server: ChildProcess;

async function startServer() {
  server = spawn(process.execPath, ['dist/server.cjs'], {
    env: { ...process.env, QUIZI_DATA: dataDir, QUIZI_PORT: String(PORT), QUIZI_NO_OPEN: '1', QUIZI_NO_TUNNEL: '1' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 50; i++) {
    if (await fetch(`${HOST}/api/app`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Server startet nicht');
}

function assert(ok: unknown, text: string) {
  if (!ok) throw new Error(`FEHLER: ${text}`);
  console.log(`  ok  ${text}`);
}

function wav(): Buffer {
  const samples = 8000;
  const b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) b.writeInt16LE(Math.sin(i / 3) * 8000, 44 + i * 2);
  return b;
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const errors: string[] = [];
const watch = (page: Page, name: string) => {
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${name}: ${m.text()}`));
  page.on('dialog', (d) => void d.accept());
};

try {
  await startServer();
  const host = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true })).newPage();
  watch(host, 'Host');
  const shot = (page: Page, name: string) => page.screenshot({ path: path.join(shots, `${name}.png`) });

  // Mediendateien erzeugen
  await host.goto(HOST);
  const image = path.join(dataDir, 'bild.png');
  const video = path.join(dataDir, 'film.webm');
  const audio = path.join(dataDir, 'ton.wav');
  writeFileSync(audio, wav());
  writeFileSync(image, Buffer.from(await host.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 2400, height: 1350 });
    const g = c.getContext('2d')!;
    g.fillStyle = '#7fb8d6'; g.fillRect(0, 0, 2400, 1350);
    g.fillStyle = '#f4f4f4'; g.beginPath(); g.moveTo(500, 1350); g.lineTo(1200, 250); g.lineTo(1900, 1350); g.fill();
    return c.toDataURL('image/png').split(',')[1]!;
  }), 'base64'));
  writeFileSync(video, Buffer.from(await host.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 320, height: 180 });
    const g = c.getContext('2d')!;
    document.body.append(c);
    let parts: Blob[] = [];
    // In einem frischen Browser läuft der Encoder erst warm, die erste Aufnahme bleibt dann leer.
    for (let attempt = 0; attempt < 6 && new Blob(parts).size < 20_000; attempt++) {
      parts = [];
      const rec = new MediaRecorder(c.captureStream(20), { mimeType: 'video/webm' });
      rec.ondataavailable = (e) => parts.push(e.data);
      rec.start();
      for (let i = 0; i < 50; i++) {
        g.fillStyle = `hsl(${i * 18} 60% 50%)`; g.fillRect(0, 0, 320, 180);
        await new Promise((r) => setTimeout(r, 50));
      }
      await new Promise((r) => { rec.onstop = r; rec.stop(); });
    }
    c.remove();
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
    return btoa(String.fromCharCode(...bytes));
  }), 'base64'));

  // Quiz erstellen
  await shot(host, '01-leer');
  await host.getByRole('button', { name: 'Neues Quiz' }).first().click();
  await host.getByLabel('Titel des Quiz').fill('Reise um die Welt');
  const add = async (type: string, text: string) => {
    if (await host.locator('.pick').isVisible()) await host.locator('.pick').getByRole('button', { name: type, exact: true }).click();
    else {
      await host.locator('.add').click();
      await host.locator('.menu:popover-open').getByRole('button', { name: type, exact: true }).click();
    }
    await host.locator('.question-text').fill(text);
  };
  const answers = async (list: string[], correct: number[]) => {
    for (const [i, t] of list.entries()) await host.getByLabel(`Antwort ${i + 1}`, { exact: true }).fill(t);
    for (const i of correct) await host.locator('.mark').nth(i).click();
  };
  const dragTo = async (page: Page, from: Locator, to: Locator) => {
    const a = (await from.boundingBox())!;
    const b = (await to.boundingBox())!;
    const x = a.x + 12;
    const y = a.y + a.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + (b.x - a.x), y + (b.y - a.y) + Math.sign(b.y - a.y) * 8, { steps: 15 });
    await shot(page, '04-ziehen');
    await page.mouse.up();
    await page.waitForTimeout(500);
  };
  await add('Single Choice', 'Welcher Berg ist der höchste der Alpen?');
  await answers(['Zugspitze', 'Mont Blanc', 'Matterhorn', 'Großglockner'], [1]);
  await host.getByLabel('Bild wählen').first().setInputFiles(image);
  await host.locator('.media-editor img').waitFor();
  await host.getByLabel('Audio wählen').setInputFiles(audio);
  await host.locator('.media-editor audio').waitFor();
  await shot(host, '02-editor');
  await host.getByLabel('Hintergrundbild wählen').setInputFiles(image);
  await host.locator('.canvas.photo').waitFor();
  await host.getByRole('button', { name: 'Vorschau' }).click();
  await host.waitForTimeout(300);
  await shot(host, '03-vorschau');
  await host.getByRole('button', { name: 'Schließen' }).click();

  await add('Wahr oder falsch', 'Australien ist breiter als der Mond.');
  await host.getByLabel('Video wählen').setInputFiles(video);
  await host.locator('.media-editor video').waitFor();
  await host.waitForFunction(() => document.querySelector('video')!.videoWidth === 320);
  await host.getByLabel('Vor der Frage').click();
  await shot(host, '03-typen');
  await add('Multiple Choice', 'Welche Städte liegen an der Donau?');
  await answers(['Wien', 'Budapest', 'Prag', 'Zürich'], [0, 1]);
  assert((await host.locator('.mark.on').count()) === 2, 'Zwei Häkchen gesetzt');
  await shot(host, '03-mehrfach');
  await dragTo(host, host.locator('.choice .grip').nth(0), host.locator('.choice .grip').nth(3));
  const grid = await host.locator('.choice > input[placeholder]').evaluateAll((l) => l.map((i) => (i as HTMLInputElement).value).join());
  assert(grid === 'Budapest,Prag,Zürich,Wien', `Antworten im Raster gezogen: ${grid}`);
  await host.locator('.choice .grip').nth(3).focus();
  for (let i = 0; i < 3; i++) {
    await host.keyboard.press('ArrowLeft');
    await host.waitForTimeout(80);
  }
  await add('Reihenfolge', 'Sortiere von Nord nach Süd.');
  await answers(['Rom', 'Oslo', 'Hamburg', 'München'], []);
  await dragTo(host, host.locator('.choice .grip').nth(0), host.locator('.choice .grip').nth(3));
  const sorted = await host.locator('.choice > input[placeholder]').evaluateAll((l) => l.map((i) => (i as HTMLInputElement).value).join());
  assert(sorted === 'Oslo,Hamburg,München,Rom', `Antworten im Editor gezogen: ${sorted}`);
  // Frage 4 nach oben ziehen und per Tastatur zurückschieben
  const labels = () => host.locator('.entry .thumb-text').allInnerTexts();
  const original = await labels();
  await dragTo(host, host.locator('.entry .grip').nth(3), host.locator('.entry .grip').nth(0));
  assert((await labels())[0] === original[3] && (await host.locator('.question-text').inputValue()) === original[3], 'Fragen gezogen, geöffnete Frage bleibt offen');
  await host.locator('.entry .grip').nth(0).focus();
  for (let i = 0; i < 3; i++) {
    await host.keyboard.press('ArrowDown');
    await host.waitForTimeout(80);
  }
  assert((await labels()).join() === original.join(), 'Umsortieren mit Pfeiltasten');
  await add('Schätzfrage', 'Wie lang ist der Rhein?');
  await host.getByLabel('Maximum').fill('2000');
  await host.getByLabel('Schritt').fill('10');
  await host.getByLabel('Einheit').fill('km');
  await host.getByLabel('Lösung').fill('1230');
  await host.getByLabel('Toleranz ±').fill('200');
  await shot(host, '04-schaetzfrage');
  await host.getByLabel('Lösung').fill('9000');
  await host.getByText('Lösung liegt außerhalb der Skala').waitFor();
  await host.getByLabel('Lösung').fill('1230');
  const time = host.locator('select[name=time]');
  await time.selectOption('60');
  await host.getByRole('button', { name: 'Zeit für alle Fragen' }).click();
  await host.locator('.entry button').nth(0).click();
  assert((await time.inputValue()) === '60', 'Zeit für alle Fragen übernommen');
  await host.getByRole('button', { name: 'Rückgängig' }).click();
  await host.waitForTimeout(200);
  assert((await time.inputValue()) === '20', 'Zeit für alle Fragen rückgängig gemacht');
  assert((await host.locator('.warn').count()) === 0, 'Alle fünf Fragetypen vollständig');

  // Schmales Fenster neben einem zweiten: Alles bleibt erreichbar, ohne dass die Seite scrollt.
  for (const [width, height] of [[960, 700], [683, 700], [500, 700]] as const) {
    await host.setViewportSize({ width, height });
    await host.waitForTimeout(400);
    const fits = await host.evaluate(() => {
      const visible = (s: string) => { const r = document.querySelector(s)!.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; };
      return document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth && ['.entry.current', '.add', '.question-text', '.choice', '.editor .primary'].every(visible);
    });
    assert(fits, `Bearbeiten passt in ${width} × ${height}`);
    await shot(host, `04-schmal-${width}`);
  }
  assert(!(await time.isVisible()), 'Einstellungen sind im schmalen Fenster eingeklappt');
  await host.getByRole('button', { name: 'Einstellungen' }).click();
  await time.selectOption('30');
  await host.waitForTimeout(400);
  await shot(host, '04-schmal-einstellungen');
  await time.selectOption('20');
  await host.keyboard.press('Escape');
  await time.waitFor({ state: 'hidden' });
  await dragTo(host, host.locator('.entry .grip').nth(1), host.locator('.entry .grip').nth(0));
  assert((await host.locator('.entry .thumb-text').first().textContent()) === original[1], 'Fragen auch in der schmalen Leiste gezogen');
  await host.locator('.entry .grip').nth(0).focus();
  await host.keyboard.press('ArrowDown');
  await host.waitForTimeout(80);
  await host.setViewportSize({ width: 1366, height: 768 });
  assert(await time.isVisible(), 'Im breiten Fenster stehen die Einstellungen wieder daneben');
  await host.getByText('Gespeichert', { exact: true }).waitFor();

  // Weitertippen, während gespeichert wird: Danach muss das Speichern weiter funktionieren.
  await host.route('**/api/quizzes/*', async (r) => {
    if (r.request().method() === 'PUT') await new Promise((done) => setTimeout(done, 200));
    await r.continue();
  });
  const title = host.getByLabel('Titel des Quiz');
  await title.fill('Reise um');
  await host.waitForTimeout(600);
  await title.fill('Reise um die');
  await host.waitForTimeout(900);
  await title.fill('Reise um die Welt');
  await host.getByText('Speichert…', { exact: true }).waitFor();
  await host.getByText('Gespeichert', { exact: true }).waitFor({ timeout: 5000 });
  assert(true, 'Speichern bleibt nach schnellem Tippen in Gang');
  await host.unroute('**/api/quizzes/*');

  // Neustart: alles noch da?
  server!.kill();
  await host.getByText('Quizi ist beendet.').waitFor();
  await startServer();
  await host.goto(HOST);
  await host.getByRole('heading', { name: 'Reise um die Welt' }).waitFor();
  assert(await host.getByText('5 Fragen').isVisible(), 'Quiz ist nach dem Neustart noch da');
  assert(await host.getByRole('button', { name: 'Spielen' }).isVisible(), 'Quiz ist spielbereit');
  const more = (name: string) => host.locator('.menu:popover-open').getByRole(name === 'Exportieren' ? 'link' : 'button', { name });
  await host.getByRole('button', { name: 'Mehr zu Reise' }).click();
  await shot(host, '05-menue');

  // Export und Import
  const [download] = await Promise.all([host.waitForEvent('download'), more('Exportieren').click()]);
  assert(download.suggestedFilename() === 'Reise um die Welt.quiz', 'Export heißt wie das Quiz');
  const exported = path.join(dataDir, 'export.quiz');
  await download.saveAs(exported);
  await host.locator('input[type=file]').setInputFiles(exported);
  await host.waitForFunction(() => document.querySelectorAll('.quizzes > li').length === 2);
  assert(true, 'Import legt eine Kopie an');
  await shot(host, '05-uebersicht');

  for (const mode of ['classic', 'full'] as const) {
    console.log(mode === 'classic' ? 'Klassisch' : 'Alles auf dem Handy');
    await host.goto(HOST);
    await host.getByRole('button', { name: 'Spielen' }).first().click();
    await host.locator('.lobby').waitFor();
    await host.getByLabel(mode === 'full' ? 'Frage + Antworten' : 'Nur Antworten').click();
    const pin = (await host.locator('.pin').textContent({ timeout: 2000 }).catch(() => null))?.replace(/\D/g, '');
    // Ohne Tunnel zeigt die Lobby keinen Link, die PIN steht dann nur im WLAN-Modus.
    if (!pin) {
      await host.getByRole('button', { name: 'Verbindung' }).click();
      await more('WLAN-Link').click();
    }
    const realPin = pin ?? (await host.locator('.pin').textContent())!.replace(/\D/g, '');
    const lan = `http://${await host.locator('.url').textContent()}`;

    const phones: Page[] = [];
    for (const name of ['Ada', 'Ben']) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
      const p = await ctx.newPage();
      watch(p, name);
      await p.goto(name === 'Ada' ? `${lan}/?pin=${realPin}` : `http://127.0.0.1:${PORT + 1}/`);
      if (name === 'Ben') await p.getByLabel('PIN').fill(realPin);
      await p.getByLabel('Dein Name').fill(name);
      await p.getByRole('button', { name: 'Bild ändern' }).click();
      await p.getByRole('button', { name: 'Fuchs' }).waitFor();
      await p.waitForTimeout(600);
      if (name === 'Ada') await shot(p, `${mode}-09-bilder`);
      if (name === 'Ada') await p.getByRole('button', { name: 'Fuchs' }).click();
      else await p.getByLabel('Eigenes Bild').setInputFiles(image);
      await p.locator('dialog[open]').waitFor({ state: 'detached' }).catch(() => {});
      await shot(p, `${mode}-09-beitritt-${name}`);
      await p.getByRole('button', { name: 'Los', exact: true }).click();
      await p.getByRole('heading', { name: 'Du bist dabei!' }).waitFor();
      phones.push(p);
    }
    const [ada, ben] = phones as [Page, Page];
    await ada.getByRole('button', { name: 'Bild ändern' }).click();
    await ada.getByRole('button', { name: 'Einhorn' }).click();
    const own = host.locator('.names .avatar.own img');
    await own.waitFor();
    await host.waitForTimeout(600);
    await shot(ada, `${mode}-10-handy-lobby`);
    assert(await own.evaluate((i: HTMLImageElement) => i.naturalWidth === 256), 'Eigenes Bild kommt verkleinert auf der Leinwand an');
    const ownUrl = await own.getAttribute('src');
    assert((await fetch(HOST + ownUrl)).ok, 'Eigenes Bild wird aus dem Speicher geliefert');
    await shot(host, `${mode}-10-lobby`);
    // Ein Knopf für alles: vor dem Klick muss die erwartete Phase zu sehen sein.
    const advance = async (from: string) => {
      await host.locator(from).waitFor();
      await host.locator('.next').click();
    };
    const tile = (p: Page, i: number) => p.locator('.tiles .tile').nth(i);
    const result = (p: Page, text: string) => p.getByRole('heading', { name: text, exact: true }).waitFor();

    await advance('.lobby');
    await host.locator('.intro').waitFor();
    await shot(host, `${mode}-11-lesen`);
    await ada.locator('.tiles').waitFor({ timeout: 16_000 });
    await host.waitForTimeout(300);
    const text = await ada.locator('body').innerText();
    assert(text.includes('Mont Blanc') === (mode === 'full') && text.includes('höchste') === (mode === 'full'), 'Handy zeigt genau das, was der Modus vorsieht');
    if (mode === 'full') assert(await ada.locator('.media img').evaluate((i: HTMLImageElement) => i.naturalWidth === 1600), 'Bild auf dem Handy, auf 1600 px verkleinert');
    await shot(host, `${mode}-12-frage`);
    assert(await host.locator('.answers').evaluate((a) => a.getBoundingClientRect().bottom <= innerHeight) && await host.locator('.controls').isVisible(), 'Antworten trotz großem Bild vollständig sichtbar');
    await shot(ada, `${mode}-13-handy`);
    await tile(ada, 1).click();
    await ada.getByRole('heading', { name: 'Antwort ist da!' }).waitFor();
    await ada.reload();
    await ada.getByRole('heading', { name: 'Antwort ist da!' }).waitFor();
    assert(true, 'Nach dem Neuladen sofort wieder im Spiel');
    await tile(ben, 0).click();
    await result(ada, 'Richtig!');
    await result(ben, 'Leider falsch');
    await host.waitForTimeout(300);
    await shot(host, `${mode}-14-aufloesung`);
    await shot(ben, `${mode}-15-falsch`);
    await advance('.question-stage .answers, .question-stage .scale');
    await host.waitForTimeout(700);
    await shot(host, `${mode}-16-rangliste`);

    await advance('.ranking');
    await host.locator('.media-stage video').waitFor();
    await host.waitForTimeout(400);
    await shot(host, `${mode}-19-video-zuerst`);
    await shot(ada, `${mode}-19-video-zuerst-handy`);
    assert(!(await host.locator('body').innerText()).includes('Australien') && !(await ada.locator('body').innerText()).includes('Australien'), 'Video läuft ohne die Frage');
    assert(await ada.locator('video').count() === (mode === 'full' ? 1 : 0), 'Handy zeigt das Video nur, wenn es soll');
    await host.locator('.intro').waitFor();
    assert(true, 'Nach dem Video kommt die Frage von selbst');
    await advance('.intro');
    await tile(ada, 0).waitFor();
    assert(await ada.evaluate(() => !!document.elementFromPoint(100, innerHeight - 100)?.closest('.tile')), 'Antworten sind sofort antippbar');
    if (mode === 'full') assert(await ada.locator('video').isVisible(), 'Video auf dem Handy');
    await shot(ada, `${mode}-20-wahrfalsch`);
    await tile(ada, 0).click();
    await tile(ben, 0).click();
    await result(ben, 'Richtig!');
    await advance('.question-stage .answers, .question-stage .scale');

    await advance('.ranking');
    await advance('.intro');
    await tile(ada, 0).click();
    await tile(ada, 1).click();
    await shot(ada, `${mode}-21-mehrfach`);
    await ada.getByRole('button', { name: 'Absenden' }).click();
    await tile(ben, 0).click();
    await ben.getByRole('button', { name: 'Absenden' }).click();
    await result(ada, 'Richtig!');
    await result(ben, 'Leider falsch');
    await advance('.question-stage .answers, .question-stage .scale');

    await advance('.ranking');
    await advance('.intro');
    await ada.locator('.puzzle').waitFor();
    // Mit echten Zeigerbewegungen sortieren
    for (const [target, city] of ['Oslo', 'Hamburg', 'München', 'Rom'].entries()) {
      const from = (await ada.locator('.puzzle li', { hasText: city }).boundingBox())!;
      const to = (await ada.locator('.puzzle li').nth(target).boundingBox())!;
      if (Math.abs(from.y - to.y) < 2) continue;
      await ada.mouse.move(from.x + 90, from.y + from.height / 2);
      await ada.mouse.down();
      for (let s = 1; s <= 20; s++) {
        await ada.mouse.move(from.x + 90, from.y + from.height / 2 + ((to.y - from.y - 12) * s) / 20);
        await ada.waitForTimeout(12);
      }
      await ada.mouse.up();
      await ada.waitForTimeout(500);
    }
    // Flüssigkeit des Zeitbalkens: In jedem Bild muss er sich bewegen.
    const steps = await ada.evaluate(async () => {
      const bar = document.querySelector('.timebar > div')!;
      const widths: number[] = [];
      for (let i = 0; i < 40; i++) {
        await new Promise(requestAnimationFrame);
        widths.push(new DOMMatrix(getComputedStyle(bar).transform).a);
      }
      return widths.slice(1).filter((w, i) => w < widths[i]!).length;
    });
    assert(steps >= 36, `Zeitbalken bewegt sich in ${steps} von 39 Bildern`);
    await shot(ada, `${mode}-22-reihenfolge`);
    await shot(host, `${mode}-23-reihenfolge-host`);
    await ada.getByRole('button', { name: 'Absenden' }).click();
    await ben.getByRole('button', { name: 'Absenden' }).click();
    await result(ada, 'Richtig!');
    await host.waitForTimeout(200);
    await shot(host, `${mode}-24-reihenfolge-loesung`);
    await advance('.question-stage .answers, .question-stage .scale');

    await advance('.ranking');
    await advance('.intro');
    await ada.locator('.slider input').fill('1250');
    await shot(ada, `${mode}-25-schaetzen`);
    await ada.getByRole('button', { name: 'Absenden' }).click();
    await ben.getByRole('button', { name: 'Absenden' }).click();
    await result(ada, 'Richtig!');
    await host.waitForTimeout(200);
    await shot(host, `${mode}-26-schaetzen-loesung`);
    assert(await host.evaluate(() => document.documentElement.scrollHeight <= innerHeight), 'Host-Bildschirm muss nicht gescrollt werden');
    assert(!/Platz|hinter/.test(await ada.locator('main').innerText()), 'Handy verrät den Sieger nicht vor dem Podest');
    await advance('.question-stage');
    await ada.getByRole('heading', { name: 'Und gewonnen hat…' }).waitFor();
    await host.locator('.bars .stop').first().waitFor();
    await shot(host, `${mode}-27-siegerehrung`);
    assert(await host.locator('.podium.done').count() === 0, 'Balken bleiben nacheinander stehen');
    await ada.getByRole('heading', { name: 'Platz 1' }).waitFor();
    assert(await host.locator('.podium.done .win').count() === 1, 'Handy zeigt den Platz erst nach der großen Leinwand');
    await host.waitForTimeout(4500);
    await shot(host, `${mode}-27-podest`);
    await shot(ada, `${mode}-28-handy-ende`);
    await host.getByRole('button', { name: 'Zur Übersicht' }).click();
    await ada.getByRole('button', { name: 'Neues Spiel' }).waitFor();
    assert((await fetch(HOST + ownUrl)).status === 404, 'Eigenes Bild ist nach dem Spiel weg');
    for (const p of phones) await p.context().close();
  }

  const unexpected = errors.filter((e) => !/ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|WebSocket connection/.test(e));
  assert(unexpected.length === 0, `Keine Fehler in den Browsern ${unexpected.join(' | ')}`);
  console.log('\nAlles in Ordnung');
} catch (e) {
  console.error((e as Error).message, errors);
  for (const [i, page] of browser.contexts().flatMap((c) => c.pages()).entries()) {
    await page.screenshot({ path: path.join(shots, `fehler-${i}.png`) }).catch(() => {});
  }
  process.exitCode = 1;
} finally {
  await browser.close();
  server!.kill();
  await new Promise((r) => setTimeout(r, 300));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
}
