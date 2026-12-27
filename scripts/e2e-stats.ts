// Statistik nach der Siegerehrung: zwölf Spieler, alle Seiten in beiden Designs und mehreren Fenstergrößen.
// node scripts/e2e-stats.ts <Ordner für Bildschirmfotos>
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';
import type { PlayerState } from '../shared/types.ts';

const shots = path.resolve(process.argv[2] ?? 'release/e2e');
mkdirSync(shots, { recursive: true });
const PORT = 4800;
const HOST = `http://localhost:${PORT}`;
const dataDir = mkdtempSync(path.join(tmpdir(), 'quizi-stats-'));
const id = '00000000-0000-4000-8000-0000000000aa';
const long = 'Welche dieser ziemlich ausführlich beschriebenen Sehenswürdigkeiten steht nicht in Frankreich, obwohl das erstaunlich viele Menschen glauben?';
mkdirSync(path.join(dataDir, 'quizzes', id, 'media'), { recursive: true });
writeFileSync(path.join(dataDir, 'quizzes', id, 'quiz.json'), JSON.stringify({
  version: 1, id, title: 'Statistik', description: '', createdAt: 1, modifiedAt: 1,
  questions: (['quiz', 'quiz', 'quiz', 'poll', 'slider', 'text', 'quiz'] as const).map((type, i) => ({
    id: `q${i}`, type, text: i === 2 ? long : `Frage Nummer ${i + 1}?`, timeLimit: 5, points: 1,
    choices: ['A', 'B', 'C'].map((text, k) => ({ text, correct: i !== 3 && k === 0 })),
    slider: { min: 0, max: 100, step: 1, correct: 50, tolerance: 20, unit: 'm' }, accepted: ['Paris'],
  })),
}));
const server = spawn(process.execPath, ['dist/server.cjs'], {
  env: { ...process.env, QUIZI_DATA: dataDir, QUIZI_PORT: String(PORT), QUIZI_NO_OPEN: '1', QUIZI_NO_TUNNEL: '1' },
  stdio: ['ignore', 'ignore', 'inherit'],
});
const browser = await chromium.launch({ channel: 'msedge' });
const errors: string[] = [];
function assert(ok: unknown, text: string) {
  if (!ok) throw new Error(`FEHLER: ${text}`);
  console.log(`  ok  ${text}`);
}
const NAMES = ['Wwwwwwwwwwwwwwwwwwww', 'Maximiliane-Charlott', 'Ben', 'Cem', 'Dana', 'Emil', 'Fatma', 'Greta', 'Hugo', 'Ida', 'Jo'];
const sockets: ReturnType<typeof io>[] = [];

try {
  for (let i = 0; i < 50 && !(await fetch(`${HOST}/api/app`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 100));
  const host = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, colorScheme: 'light' })).newPage();
  host.on('pageerror', (e) => errors.push(e.message));
  // Zählt jeden Ton, der geplant wird.
  await host.addInitScript(() => {
    const start = OscillatorNode.prototype.start;
    Object.assign(window, { tones: 0 });
    OscillatorNode.prototype.start = function (at) {
      (window as unknown as { tones: number }).tones++;
      start.call(this, at);
    };
  });
  const tones = () => host.evaluate(() => (window as unknown as { tones: number }).tones);
  await host.goto(HOST);
  await host.getByRole('button', { name: 'Spielen' }).click();
  await host.getByRole('button', { name: 'Verbindung' }).click();
  await host.locator('.menu:popover-open').getByRole('button', { name: 'WLAN-Link' }).click();
  const pin = (await host.locator('.pin').textContent())!.replace(/\D/g, '');

  const phone = await (await browser.newContext({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true })).newPage();
  phone.on('pageerror', (e) => errors.push(e.message));
  await phone.goto(`http://127.0.0.1:${PORT + 1}/?pin=${pin}`);
  await phone.getByLabel('Dein Name').fill('Ada');
  await phone.getByRole('button', { name: 'Los', exact: true }).click();
  await phone.getByRole('heading', { name: 'Du bist dabei!' }).waitFor();
  for (const [n, name] of NAMES.entries()) {
    const socket = io(`http://127.0.0.1:${PORT + 1}`, { transports: ['websocket'] });
    sockets.push(socket);
    let done = -1;
    socket.on('rtt', (reply: () => void) => reply());
    socket.on('state', (s: PlayerState) => {
      if (s.phase !== 'answering' || s.questionIndex === done) return;
      const q = (done = s.questionIndex);
      // Der Letzte schläft bei einer Frage ein, die Reihenfolge wechselt mit jeder Frage.
      if (n === 10 && q === 5) return;
      const wait = q === 1 && n === 9 ? 4600 : 150 + n * 90 + ((q * 7 + n * 3) % 5) * 120;
      const value = q === 4 ? 20 + n * 5 : q === 5 ? (n % 3 === 0 ? 'Donaudampfschifffahrtsgesellschaft' : 'Paris') : q === 2 ? (n === 4 ? 0 : 1) : (n + q) % 4 === 0 ? 1 : 0;
      setTimeout(() => socket.emit('answer', { questionIndex: q, value }, () => {}), wait);
    });
    await new Promise((r) => socket.emit('join', { pin, name }, r));
  }

  await host.waitForTimeout(500);
  await host.screenshot({ path: path.join(shots, 'statistik-lobby.png') });
  assert(await host.getByLabel('Klein', { exact: true }).isChecked(), 'Statistik ist anfangs klein');
  await host.getByLabel('Groß', { exact: true }).click();
  const next = host.locator('.next');
  await next.click();
  for (let q = 0; q < 7; q++) {
    await host.locator('.intro').waitFor();
    await next.click();
    if (q === 4) await phone.locator('.slider input').fill('52');
    if (q === 5) await phone.locator('.type-answer input').fill('Paris');
    if (q === 4 || q === 5) await phone.getByRole('button', { name: 'Absenden' }).click();
    else await phone.locator('.tiles .tile').first().click();
    await host.locator('.question-stage .count').first().waitFor({ state: 'detached', timeout: 9000 });
    await next.click();
    // Nach der Umfrage und der letzten Frage gibt es keine Rangliste.
    if (q !== 3 && q !== 6) {
      await host.locator('.ranking').waitFor();
      await next.click();
    }
  }
  await host.locator('.podium').waitFor();
  // Jede Größe bekommt ihr eigenes Fenster, damit alle gleichzeitig blättern können.
  const windows = await Promise.all(([['breit', 1366, 768, 'light'], ['dunkel', 1920, 1080, 'dark'], ['klein', 1024, 600, 'light'], ['schmal', 640, 800, 'dark']] as const).map(async ([size, width, height, colorScheme]) => {
    const page = await (await browser.newContext({ viewport: { width, height }, colorScheme, reducedMotion: 'reduce' })).newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${HOST}/#/play`);
    return { size, page };
  }));
  assert(await host.getByRole('button', { name: 'Statistik' }).count() === 0, 'Statistik erst nach der Siegerehrung');
  await phone.locator('.own-stats').waitFor({ timeout: 30_000 });
  await phone.waitForTimeout(1200);
  await phone.screenshot({ path: path.join(shots, 'statistik-handy.png') });
  assert(await phone.locator('.own-stats > div').count() === 4, 'Handy zeigt die eigenen Werte');
  await host.getByRole('button', { name: 'Statistik' }).click();
  const quiet = await tones();
  await host.locator('.recap').waitFor();

  // Erst einmal zügig durchblättern: Jede Seite muss sofort loslegen und flüssig bleiben.
  const pause = (ms: number) => host.waitForTimeout(ms);
  await pause(600);
  const total = await host.locator('.recap-progress span').count();
  const late: string[] = [];
  const flip = (key: string) => host.evaluate(async (k) => {
    const start = performance.now();
    const old = document.querySelector('.recap-page');
    dispatchEvent(new KeyboardEvent('keydown', { key: k }));
    let shown = 0;
    let worst = 0;
    for (let last = start; last - start < 350;) {
      await new Promise(requestAnimationFrame);
      const now = performance.now();
      worst = Math.max(worst, now - last);
      last = now;
      if (!shown && document.querySelector('.recap-page') !== old) shown = now - start;
    }
    return { shown: Math.round(shown), worst: Math.round(worst) };
  }, key);
  for (let i = 1; i < total; i++) {
    const { shown, worst } = await flip('ArrowRight');
    if (!shown || shown > 250 || worst > 250) late.push(`${i}: ${shown}/${worst} ms`);
  }
  assert(late.length === 0, `Seiten wechseln ohne Hänger ${late.join(', ')}`);
  assert((await tones()) > quiet + 100, 'Während der Statistik läuft Musik');
  await host.keyboard.press('ArrowLeft');
  await host.locator('.recap-progress .seen').nth(total - 1).waitFor({ state: 'detached' });
  assert(true, 'Zurückblättern');
  await host.getByRole('button', { name: 'Weiter' }).click();

  const visit = async ({ size, page }: (typeof windows)[number]) => {
    await page.getByRole('button', { name: 'Statistik' }).click();
    const titles: string[] = [];
    for (let i = 0; i < total; i++) {
      await page.locator('.recap-progress .seen').nth(i).waitFor({ state: 'attached' });
      await page.waitForTimeout(120);
      const title = await page.locator('.recap h1').innerText();
      titles.push(title);
      await page.screenshot({ path: path.join(shots, `statistik-${String(i + 1).padStart(2, '0')}-${size}.png`) });
      const fit = await page.locator('.recap').evaluate((m) => ({ down: m.scrollHeight - m.clientHeight, side: m.scrollWidth - m.clientWidth }));
      if (fit.down > 1 || fit.side > 1) throw new Error(`FEHLER: „${title}“ passt nicht (${size}): ${JSON.stringify(fit)}`);
      if (i < total - 1) await page.keyboard.press(i % 2 ? 'ArrowRight' : 'Enter');
    }
    return titles;
  };
  const [seen] = (await Promise.all(windows.map(visit))) as [string[]];
  console.log(`      ${seen.join(', ')}`);
  assert(total >= 25 && new Set(seen).size === total, `${total} verschiedene Seiten, jede passt ohne Scrollen`);
  await host.getByRole('button', { name: 'Nochmal spielen' }).click();
  await host.locator('.lobby').waitFor();
  assert(await host.locator('.recap').count() === 0, 'Nochmal spielen führt in eine neue Lobby');
  const after = await tones();
  await host.waitForTimeout(3000);
  assert((await tones()) === after, 'Musik endet mit der Statistik');
  assert(await host.getByLabel('Groß', { exact: true }).isChecked(), 'Größe bleibt gemerkt');
  assert(errors.length === 0, `Keine Fehler ${errors.join()}`);
  console.log('\nAlles in Ordnung');
} catch (e) {
  console.error((e as Error).message, errors);
  for (const [i, p] of browser.contexts().flatMap((c) => c.pages()).entries()) await p.screenshot({ path: path.join(shots, `statistik-fehler-${i}.png`) }).catch(() => {});
  process.exitCode = 1;
} finally {
  sockets.forEach((s) => s.close());
  await browser.close();
  server.kill();
  await new Promise((r) => setTimeout(r, 300));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
}
