// Bilder- und GIF-Suche im echten Browser, mit nachgebauten Antworten von Pixabay und KLIPY.
// node scripts/e2e-search.ts <Ordner für Bildschirmfotos>
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const shots = path.resolve(process.argv[2] ?? 'release/e2e');
mkdirSync(shots, { recursive: true });
const HOST = 'http://localhost:4300';
const dataDir = mkdtempSync(path.join(tmpdir(), 'quizi-search-'));
const GIF = 'https://static.klipy.com/ii/935d7ab9d8c6202580a668421940ec81/14/af/eUbp2uNc.webp';

// Ersetzt im Serverprozess nur Pixabay. Jedes Bild ist eine 1x1-PNG-Datei.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEAQH/7yMK/gAAAABJRU5ErkJggg==';
const fake = `
const real = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = new URL(url);
  if (u.hostname !== 'pixabay.com') return real(url, init);
  if (u.pathname.startsWith('/get/')) return new Response(Buffer.from('${PNG}', 'base64'));
  if (u.searchParams.get('key') !== '123-richtig') return new Response('[ERROR 400] Invalid or missing API key', { status: 400 });
  if (u.searchParams.get('q') === 'xyz') return Response.json({ totalHits: 0, hits: [] });
  const page = Number(u.searchParams.get('page'));
  return Response.json({ totalHits: 45, hits: Array.from({ length: page === 1 ? 30 : 15 }, (_, i) => ({
    id: page * 100 + i, tags: 'winter, schnee', user: 'Ada', webformatURL: 'https://pixabay.com/get/' + (page * 100 + i) + '_640.jpg',
    webformatWidth: 640, webformatHeight: i % 3 ? 427 : 900, largeImageURL: 'https://pixabay.com/get/' + i + '_1280.jpg' })) });
};`;
const server = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(fake)}`, 'dist/server.cjs'], {
  env: { ...process.env, QUIZI_DATA: dataDir, QUIZI_PORT: '4300', QUIZI_NO_OPEN: '1', QUIZI_NO_TUNNEL: '1' },
  stdio: ['ignore', 'ignore', 'inherit'],
});
const assert = (ok: unknown, text: string) => {
  if (!ok) throw new Error(`FEHLER: ${text}`);
  console.log(`  ok  ${text}`);
};

const browser = await chromium.launch({ channel: 'msedge' });
try {
  for (let i = 0; i < 50 && !(await fetch(`${HOST}/api/app`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 100));
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const opened: string[] = [];
  const reported: string[] = [];
  await context.route(/^https:\/\/(pixabay\.com|partner\.klipy\.com)\/(accounts|api-keys)/, (r) => {
    opened.push(r.request().url());
    return r.fulfill({ contentType: 'text/html', body: 'Anmeldung' });
  });
  await context.route('https://pixabay.com/get/**', (r) => {
    const n = Number(r.request().url().match(/(\d+)_/)?.[1] ?? 0);
    return r.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="427"><rect width="640" height="427" fill="hsl(${n * 37} 60% 60%)"/></svg>` });
  });
  await context.route('https://api.klipy.com/**', (r) => {
    const u = new URL(r.request().url());
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    if (r.request().method() !== 'GET') {
      if (r.request().method() === 'POST') reported.push(`${u.pathname} ${r.request().postData()}`);
      return r.fulfill({ headers, json: { result: true } });
    }
    if (!u.pathname.startsWith('/api/v1/gutekey/')) return r.fulfill({ status: 404, headers, json: { result: false, errors: { message: ['The provided API key is invalid.'] } } });
    const f = { webp: { url: GIF, width: 498, height: 498, size: 285228 } };
    return r.fulfill({ headers, json: { result: true, data: { has_next: false, data: Array.from({ length: 12 }, (_, i) => ({ slug: `gif-${i}`, title: `Hallo ${i}`, type: 'gif', file: { hd: f, md: f, sm: f } })) } } });
  });
  const host = await context.newPage();
  const errors: string[] = [];
  host.on('pageerror', (e) => errors.push(e.message));
  const shot = async (name: string) => {
    await host.waitForTimeout(700);
    await host.screenshot({ path: path.join(shots, `s-${name}.png`) });
  };

  await host.goto(HOST);
  await host.getByRole('button', { name: 'Neues Quiz' }).first().click();
  await host.locator('.pick').getByRole('button', { name: 'Single Choice' }).click();
  assert((await host.getByRole('button', { name: 'Bildersuche' }).count()) + (await host.getByRole('button', { name: 'GIF' }).count()) === 0, 'Ohne Schlüssel keine Suche im Editor');
  await host.getByRole('link', { name: 'Zur Übersicht' }).click();
  await host.getByRole('button', { name: 'Mehr', exact: true }).click();
  await host.getByRole('button', { name: 'Einstellungen' }).click();
  const popup = context.waitForEvent('page');
  await host.getByRole('switch', { name: 'Bildersuche' }).click();
  await (await popup).waitForLoadState();
  await (await popup).close();
  assert(opened[0]?.includes('pixabay.com/accounts/register'), 'Einschalten ohne Schlüssel öffnet die Anmeldung');
  await shot('1-einrichten');
  await host.getByLabel('Hier einfügen').fill('123-falsch');
  await host.getByRole('button', { name: 'Aktivieren' }).click();
  await host.getByText('Pixabay kennt diesen Schlüssel nicht.').waitFor();
  await host.getByLabel('Hier einfügen').fill(' 123-richtig ');
  await host.getByRole('button', { name: 'Aktivieren' }).click();
  await host.getByRole('button', { name: 'Schlüssel ändern' }).waitFor();
  assert(true, 'Falscher Schlüssel abgelehnt, richtiger übernommen');
  const popup2 = context.waitForEvent('page');
  await host.getByRole('switch', { name: 'GIF-Suche' }).click();
  await (await popup2).close();
  await host.getByLabel('Hier einfügen').fill('schlecht');
  await host.getByRole('button', { name: 'Aktivieren' }).click();
  await host.getByText('KLIPY kennt diesen Schlüssel nicht.').waitFor();
  await host.getByLabel('Hier einfügen').fill('gutekey');
  await host.getByRole('button', { name: 'Aktivieren' }).click();
  await host.getByRole('button', { name: 'Schlüssel ändern' }).nth(1).waitFor();
  await shot('2-aktiv');
  await host.getByRole('switch', { name: 'Bildersuche' }).click();
  await host.locator('[role=switch]:not(:checked)').waitFor();
  const tabs = context.pages().length;
  await host.getByRole('switch', { name: 'Bildersuche' }).click();
  await host.waitForFunction(() => document.querySelectorAll('[role=switch]:checked').length === 2);
  assert(context.pages().length === tabs, 'Aus- und Einschalten behält den Schlüssel');
  await host.getByRole('button', { name: 'Schließen' }).click();

  await host.locator('.quizzes h2 a').first().click();
  await host.locator('.question-text').fill('Wo ist das?');
  await host.getByRole('button', { name: 'Bildersuche' }).click();
  await host.locator('.result').nth(29).waitFor();
  await host.getByRole('button', { name: 'Mehr', exact: true }).click();
  await host.locator('.result').nth(44).waitFor();
  await host.getByRole('searchbox').fill('xyz');
  await host.getByRole('button', { name: 'Suchen', exact: true }).click();
  await host.getByText('Nichts gefunden').waitFor();
  await host.getByRole('searchbox').fill('winter');
  await host.keyboard.press('Enter');
  await host.locator('.result').nth(29).waitFor();
  await shot('3-bilder');
  await host.locator('.result').first().click();
  await host.locator('.media-item img').waitFor();
  assert((await host.locator('.media-item img').getAttribute('src'))!.startsWith('/api/'), 'Pixabay-Bild liegt auf dem PC');
  await host.locator('dialog').waitFor({ state: 'detached' });
  await host.getByRole('button', { name: 'Bild entfernen' }).click();
  await host.getByRole('button', { name: 'GIF', exact: true }).click();
  await host.getByPlaceholder('Search KLIPY').fill('hallo');
  await host.keyboard.press('Enter');
  await host.locator('.result').nth(11).waitFor();
  await host.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>('.result img')].every((i) => i.naturalWidth > 0));
  assert(true, 'GIF-Vorschauen geladen');
  await shot('4-gifs');
  await host.locator('.result').nth(2).click();
  await host.locator('dialog').waitFor({ state: 'detached' });
  assert((await host.locator('.media-item img').getAttribute('src')) === GIF, 'GIF kommt direkt von KLIPY');
  assert(reported[0] === '/api/v1/gutekey/gifs/share/gif-2 {"q":"hallo"}', 'Verwendung an KLIPY gemeldet');
  await host.getByLabel('Antwort 1', { exact: true }).fill('A');
  await host.getByLabel('Antwort 2', { exact: true }).fill('B');
  await host.locator('.mark').first().click();
  await host.getByRole('button', { name: 'Bild für Antwort 1' }).click();
  await host.locator('.menu:popover-open').getByRole('button', { name: 'Bildersuche' }).click();
  await host.locator('.result').nth(3).click();
  await host.locator('.choice img').waitFor();
  await host.locator('dialog').waitFor({ state: 'detached' });
  await host.getByRole('button', { name: 'Hintergrund suchen' }).click();
  await host.locator('.result').nth(4).click();
  await host.locator('.canvas.photo').waitFor();
  await host.locator('dialog').waitFor({ state: 'detached' });
  assert(true, 'Bilder für Antwort und Hintergrund übernommen');
  await shot('5-editor');

  await host.getByRole('button', { name: 'Spielen' }).click();
  await host.locator('.lobby').waitFor();
  await host.getByLabel('Frage + Antworten').click();
  await host.getByRole('button', { name: 'Verbindung' }).click();
  await host.getByRole('button', { name: 'WLAN-Link' }).click();
  const pin = (await host.locator('.pin').textContent())!.replace(/\D/g, '');
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage();
  await phone.goto(`http://127.0.0.1:4301/?pin=${pin}`);
  await phone.getByLabel('Dein Name').fill('Ada');
  await phone.getByRole('button', { name: 'Los' }).click();
  await phone.getByRole('heading', { name: 'Du bist dabei!' }).waitFor();
  await host.locator('.next').click();
  await phone.locator('.media img').waitFor({ timeout: 20000 });
  assert(await phone.locator('.media img').evaluate((i: HTMLImageElement, url) => i.src === url && i.naturalWidth > 100, GIF), 'GIF auf dem Handy geladen');
  await shot('6-spiel');
  await phone.screenshot({ path: path.join(shots, 's-7-handy.png') });
  assert(errors.length === 0, `Keine Fehler ${errors.join()}`);
  console.log('\nAlles in Ordnung');
} finally {
  await browser.close();
  server.kill();
  await new Promise((r) => setTimeout(r, 500));
  rmSync(dataDir, { recursive: true, force: true });
}
