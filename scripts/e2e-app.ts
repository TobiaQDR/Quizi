// App-Modus: Beenden mit dem letzten Fenster, Weiterlaufen im Spiel, Doppelklick auf .quiz-Dateien.
// node scripts/e2e-app.ts
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const HOST = 'http://localhost:4400';
const dataDir = mkdtempSync(path.join(tmpdir(), 'quizi-app-'));
const env = { ...process.env, QUIZI_APP: '1', QUIZI_DATA: dataDir, QUIZI_PORT: '4400', QUIZI_NO_OPEN: '1', QUIZI_NO_TUNNEL: '1' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const assert = (ok: unknown, text: string) => {
  if (!ok) throw new Error(`FEHLER: ${text}`);
  console.log(`  ok  ${text}`);
};
const start = async (...args: string[]): Promise<ChildProcess> => {
  const p = spawn(process.execPath, ['dist/server.cjs', ...args], { env, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 50 && !(await fetch(`${HOST}/api/app`).then((r) => r.ok, () => false)); i++) await sleep(100);
  return p;
};
const quizzes = async () => (await (await fetch(`${HOST}/api/quizzes`)).json()) as { id: string; title: string }[];

const browser = await chromium.launch({ channel: 'msedge' });
let server = await start();
try {
  const page = async (hash = '') => {
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await p.goto(`${HOST}/?app${hash}`);
    await p.locator('.top').waitFor();
    await sleep(300);
    return p;
  };
  const quiz = await (await fetch(`${HOST}/api/quizzes`, { method: 'POST' })).json();
  const question = { id: 'a', type: 'quiz', text: 'F', timeLimit: 20, points: 1, choices: [{ text: 'A', correct: true }, { text: 'B', correct: false }] };
  await fetch(`${HOST}/api/quizzes/${quiz.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...quiz, title: 'Test', questions: [question] }) });
  const file = path.join(dataDir, 'mein ä.quiz');
  writeFileSync(file, Buffer.from(await (await fetch(`${HOST}/api/quizzes/${quiz.id}/export`)).arrayBuffer()));

  const first = await page('#/importiert');
  await first.getByText('Quiz importiert').waitFor();
  assert(first.url() === `${HOST}/?app#/`, 'Meldung nach dem Import, danach normale Adresse');
  const theme = () => first.evaluate(() => document.documentElement.dataset.theme);
  await first.getByRole('button', { name: 'Mehr', exact: true }).click();
  await first.getByRole('button', { name: 'Einstellungen' }).click();
  assert(await theme() === 'light', 'Design folgt dem System (hell)');
  await first.emulateMedia({ colorScheme: 'dark' });
  await sleep(200);
  assert(await theme() === 'dark', 'Design folgt dem System (dunkel)');
  await first.getByLabel('Hell').click();
  await sleep(600);
  assert(await theme() === 'light', 'Eigene Wahl geht vor');
  await first.reload();
  await first.locator('.top').waitFor();
  assert(await theme() === 'light', 'Eigene Wahl bleibt nach dem Neuladen');
  await first.getByRole('button', { name: 'Mehr', exact: true }).click();
  assert(await first.getByRole('button', { name: 'Im Browser öffnen' }).isVisible(), 'Wechsel in den Browser angeboten');
  await first.keyboard.press('Escape');
  const second = await page('#/import-fehler');
  await second.getByText('keine gültige Quiz-Datei').waitFor();
  await second.close();
  await first.reload();
  await sleep(10_000);
  assert(server.exitCode === null, 'Zweites Fenster schließen und neu laden beendet nichts');

  await first.getByRole('button', { name: 'Spielen' }).click();
  await first.locator('.lobby').waitFor();
  await first.close();
  await sleep(10_000);
  assert(server.exitCode === null, 'Fenster mitten im Spiel zu: läuft weiter');

  const again = spawn(process.execPath, ['dist/server.cjs', file], { env, stdio: 'ignore' });
  await new Promise((r) => again.once('exit', r));
  assert((await quizzes()).length === 2, 'Doppelklick auf .quiz bei laufendem Programm');

  const last = await page();
  await last.getByRole('link', { name: 'Zum Spiel' }).click();
  await last.getByRole('button', { name: /beenden/i }).first().click();
  await last.locator('.quizzes').waitFor();
  await last.close({ runBeforeUnload: true });
  for (let i = 0; i < 30 && server.exitCode === null; i++) await sleep(500);
  assert(server.exitCode === 0, 'Letztes Fenster zu: Programm beendet');

  server = await start(file);
  // Der Server antwortet schon, während er die Datei noch einliest.
  for (let i = 0; i < 50 && (await quizzes()).length < 3; i++) await sleep(100);
  assert((await quizzes()).length === 3, 'Doppelklick auf .quiz startet das Programm');
  console.log('\nAlles in Ordnung');
} finally {
  await browser.close();
  server.kill();
  await sleep(500);
  rmSync(dataDir, { recursive: true, force: true });
}
