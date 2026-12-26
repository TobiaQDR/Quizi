// Cloudflare fällt mitten im Spiel aus: Wechsel ins WLAN, Name und Punkte bleiben.
// node scripts/e2e-wlan.ts <Ordner für Bildschirmfotos>
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const shots = path.resolve(process.argv[2] ?? 'release/e2e');
mkdirSync(shots, { recursive: true });
const PORT = 4400;
const HOST = `http://localhost:${PORT}`;
const dataDir = mkdtempSync(path.join(tmpdir(), 'quizi-wlan-'));
// Ein fehlendes cloudflared wirkt für die Oberfläche wie ein Ausfall.
const server = spawn(process.execPath, ['dist/server.cjs'], {
  env: { ...process.env, QUIZI_DATA: dataDir, QUIZI_PORT: String(PORT), QUIZI_NO_OPEN: '1', QUIZI_CLOUDFLARED: path.join(dataDir, 'fehlt.exe') },
  stdio: ['ignore', 'ignore', 'inherit'],
});
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  for (let i = 0; i < 50 && !(await fetch(`${HOST}/api/app`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 100));
  const quiz = await (await fetch(`${HOST}/api/quizzes`, { method: 'POST' })).json();
  const q = { type: 'quiz', text: 'Frage?', timeLimit: 20, points: 1, choices: [{ text: 'Ja', correct: true }, { text: 'Nein', correct: false }] };
  await fetch(`${HOST}/api/quizzes/${quiz.id}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...quiz, title: 'Ausfalltest', questions: [{ ...q, id: 'a' }, { ...q, id: 'b' }] }),
  });

  const host = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  let pin = '';
  host.on('websocket', (ws) => ws.on('framereceived', (f) => (pin = String(f.payload).match(/"pin":"(\d+)"/)?.[1] ?? pin)));
  await host.goto(HOST);
  host.setDefaultTimeout(8000);
  await host.getByRole('button', { name: 'Spielen' }).click();
  await host.getByRole('button', { name: 'Im WLAN spielen' }).waitFor();
  await host.screenshot({ path: path.join(shots, 'wlan-1-ausfall.png') });

  // Ada spielt zuerst über die Adresse, auf die sonst der Tunnel zeigt.
  const join = async (url: string) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 780 } });
    const page = await context.newPage();
    await page.goto(url);
    await page.getByLabel('Dein Name').fill('Ada');
    await page.getByRole('button', { name: 'Los', exact: true }).click();
    return page;
  };
  for (let i = 0; i < 50 && !pin; i++) await host.waitForTimeout(100);
  const before = await join(`http://127.0.0.1:${PORT + 1}/?pin=${pin}`);
  await before.getByRole('heading', { name: 'Du bist dabei!' }).waitFor();
  await host.locator('.next').click();
  await host.locator('.intro').waitFor();
  await host.locator('.next').click();
  await before.locator('.tile').first().click();
  await before.getByRole('heading', { name: 'Richtig!' }).waitFor();
  const score = await before.locator('.score').getAttribute('aria-label');
  await before.context().close();

  await host.getByRole('button', { name: 'Beitritt zeigen' }).click();
  await host.getByRole('button', { name: 'Im WLAN spielen' }).click();
  await host.locator('img.qr').waitFor();
  await host.screenshot({ path: path.join(shots, 'wlan-2-link.png') });
  const address = await host.locator('.url').textContent();
  const after = await join(`http://${address}/?pin=${pin}`);
  await after.locator('.score').waitFor();
  if ((await after.locator('.score').getAttribute('aria-label')) !== score || score === '0 Punkte') throw new Error('Punkte sind nicht erhalten geblieben');
  if ((await host.locator('.names li').count()) !== 1) throw new Error('Spieler wurde doppelt angelegt');
  console.log(`Alles in Ordnung: Wechsel ins WLAN (${address}), ${score} erhalten`);
} catch (e) {
  for (const p of browser.contexts().flatMap((c) => c.pages())) await p.screenshot({ path: path.join(shots, 'wlan-fehler.png') });
  console.error('FEHLER:', (e as Error).message);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.kill();
  await new Promise((r) => setTimeout(r, 300));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
}