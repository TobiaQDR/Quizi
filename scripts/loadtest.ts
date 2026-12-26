// Spielt ein ganzes Quiz mit vielen simulierten Spielern.
// node scripts/loadtest.ts [--players 50] [--transport websocket|polling] [--local]
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { io, type Socket } from 'socket.io-client';
import type { AnswerValue, ConnectionState, HostState, HostToServer, JoinReply, PlayerState, PlayerToServer, Quiz, ServerToHost, ServerToPlayer } from '../shared/types.ts';

const { values: args } = parseArgs({
  options: {
    players: { type: 'string', default: '50' },
    transport: { type: 'string', default: 'websocket' },
    local: { type: 'boolean', default: false },
  },
});
const COUNT = Number(args.players);
const PORT = 4100;
const HOST = `http://localhost:${PORT}`;
const IMAGE_BYTES = 300_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const failures: string[] = [];
const check = (ok: boolean, text: string) => {
  console.log(`${ok ? '  ok    ' : '  FEHLER'} ${text}`);
  if (!ok) failures.push(text);
};
const until = async (what: string, test: () => boolean, ms = 30_000) => {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error(`Zeitüberschreitung: ${what}`);
    await sleep(20);
  }
};
const percentile = (list: number[], p: number) => Math.round([...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * p)] ?? 0);

const dataDir = mkdtempSync(path.join(tmpdir(), 'quizi-load-'));
const server = spawn(process.execPath, ['dist/server.cjs'], {
  env: { ...process.env, QUIZI_DATA: dataDir, QUIZI_PORT: String(PORT), QUIZI_NO_OPEN: '1', ...(args.local ? { QUIZI_NO_TUNNEL: '1' } : {}) },
  stdio: ['ignore', 'ignore', 'inherit'],
});

interface Sim {
  socket: Socket<ServerToPlayer, PlayerToServer>;
  token?: string;
  state?: PlayerState;
  arrivals: number[];
}

async function run() {
  await sleep(1500);
  const host: Socket<ServerToHost, HostToServer> = io(HOST, { transports: ['websocket'] });
  let hs: HostState | null = null;
  let conn: ConnectionState | undefined;
  host.on('state', (s) => (hs = s));
  host.on('connection', (c) => (conn = c));
  const state = () => hs as HostState | null;

  let base = `http://127.0.0.1:${PORT + 1}`;
  if (!args.local) {
    await until('Tunnel', () => conn?.tunnel.status === 'ready' || conn?.tunnel.status === 'error', 120_000);
    if (!conn?.tunnel.url) throw new Error(conn?.tunnel.message);
    if (conn.tunnel.message) console.log(`  Hinweis: ${conn.tunnel.message}`);
    base = conn.tunnel.url;
  }
  console.log(`\n${COUNT} Spieler, ${args.transport}, ${args.local ? 'lokal' : 'über den Tunnel'}`);

  // Quiz anlegen
  const quiz = (await (await fetch(`${HOST}/api/quizzes`, { method: 'POST' })).json()) as Quiz;
  const upload = await fetch(`${HOST}/api/quizzes/${quiz.id}/media`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: randomBytes(IMAGE_BYTES) });
  const { file } = (await upload.json()) as { file: string };
  const c = (text: string, correct = false) => ({ text, correct });
  const common = { timeLimit: 20, points: 1 as const };
  quiz.title = 'Lasttest';
  quiz.questions = [
    { ...common, id: '1', type: 'quiz', text: 'Frage 1', media: { kind: 'image', file }, choices: [c('A'), c('B', true), c('C'), c('D')] },
    { ...common, id: '2', type: 'truefalse', text: 'Frage 2', choices: [c('Wahr', true), c('Falsch')] },
    { ...common, id: '3', type: 'multi', text: 'Frage 3', choices: [c('A', true), c('B', true), c('C'), c('D')] },
    { ...common, id: '4', type: 'puzzle', text: 'Frage 4', choices: [c('eins'), c('zwei'), c('drei'), c('vier')] },
    { ...common, id: '5', type: 'slider', text: 'Frage 5', choices: [], slider: { min: 0, max: 100, step: 1, correct: 50, tolerance: 10, unit: '' } },
  ];
  const saved = await fetch(`${HOST}/api/quizzes/${quiz.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(quiz) });
  if (!saved.ok) throw new Error(await saved.text());
  const created = await new Promise<{ ok: boolean }>((r) => host.emit('create', { quizId: quiz.id, mode: 'full' }, r));
  if (!created.ok) throw new Error(JSON.stringify(created));
  await until('Lobby', () => state()?.phase === 'lobby');
  const pin = state()!.pin;

  // Sicherheit
  for (const p of ['/api/quizzes', `/api/quizzes/${quiz.id}`, `/media/${file}`, '/api/app', '/..%2fserver.cjs']) {
    const res = await fetch(base + p);
    check(res.status >= 400 && res.status < 500, `Von außen gesperrt: ${p.slice(0, 40)} (${res.status})`);
  }

  // Beitreten
  let leaks = 0;
  const connect = (sim: Partial<Sim>, name?: string) =>
    new Promise<Sim>((resolve, reject) => {
      const start = performance.now();
      const socket: Socket<ServerToPlayer, PlayerToServer> = io(base, { transports: [args.transport as 'websocket'], forceNew: true });
      const s = Object.assign(sim, { socket, arrivals: sim.arrivals ?? [] }) as Sim;
      socket.on('rtt', (reply) => reply());
      socket.on('state', (next) => {
        if (next.phase !== s.state?.phase) s.arrivals.push(performance.now());
        s.state = next;
        const text = JSON.stringify(next);
        if ((next.phase === 'intro' || next.phase === 'answering') && /"(correct|solution|tolerance|result)"/.test(text)) leaks++;
      });
      socket.once('connect', () => {
        socket.emit('join', { pin, name, token: s.token }, (r: JoinReply) => {
          if (!r.ok) return reject(new Error(r.error));
          s.token = r.token;
          joinTimes.push(performance.now() - start);
          resolve(s);
        });
      });
      setTimeout(() => reject(new Error('Beitritt dauert zu lange')), 30_000).unref();
    });
  const joinTimes: number[] = [];
  const joins = await Promise.allSettled(Array.from({ length: COUNT }, (_, i) => connect({}, `Spieler ${i + 1}`)));
  const sims = joins.flatMap((j) => (j.status === 'fulfilled' ? [j.value] : []));
  check(sims.length === COUNT, `${sims.length}/${COUNT} gleichzeitig beigetreten (Median ${percentile(joinTimes, 0.5)} ms, langsamster ${percentile(joinTimes, 1)} ms)`);

  const next = () => host.emit('action', { type: 'next', phase: state()!.phase, questionIndex: state()!.questionIndex });
  const all = (phase: string, index: number) => () => sims.every((s) => s.state?.phase === phase && s.state.questionIndex === index);

  next();
  for (let q = 0; q < 5; q++) {
    await until(`Frage ${q + 1} Lesezeit`, all('intro', q));
    if (q === 0) {
      const start = performance.now();
      const loads = await Promise.all(
        sims.map(async (s) => {
          const res = await fetch(base + s.state!.preload![0]!);
          const size = (await res.arrayBuffer()).byteLength;
          s.socket.emit('ready', 0);
          return { ok: res.ok && size === IMAGE_BYTES, status: res.status, cache: res.headers.get('cf-cache-status') };
        }),
      );
      const bad = loads.filter((l) => !l.ok);
      check(bad.length === 0, `Bild (300 KB) von allen gleichzeitig geladen in ${Math.round(performance.now() - start)} ms, Fehler: ${bad.map((b) => b.status).join(',') || 'keine'}, Cloudflare-Cache: ${loads.filter((l) => l.cache === 'HIT').length}x`);
    }
    if (q === 2) {
      const dropped = sims.slice(0, 10);
      const before = dropped.map((s) => s.state!.score);
      dropped.forEach((s) => s.socket.disconnect());
      await sleep(300);
      await Promise.all(dropped.map((s) => connect(s)));
      await until('Stand nach Rückkehr', () => dropped.every((s) => s.socket.connected));
      check(dropped.every((s, i) => s.state!.score === before[i]!) && state()!.players.length === COUNT, '10 Spieler getrennt und mit Punkten zurückgekehrt');
    }
    await until(`Frage ${q + 1} Antworten`, all('answering', q));
    const spread = sims.map((s) => s.arrivals.at(-1)!);
    const accepted = await Promise.all(
      sims.map(async (s, i) => {
        const choices = s.state!.question!.choices;
        const order = ['eins', 'zwei', 'drei', 'vier'].map((t) => choices.findIndex((x) => x.text === t));
        const wrong = i % 5 === 4;
        const values: AnswerValue[] = [wrong ? 0 : 1, wrong ? 1 : 0, wrong ? [0, 2] : [0, 1], wrong ? [...order].reverse() : order, wrong ? 5 : 50];
        return new Promise<boolean>((r) => s.socket.emit('answer', { questionIndex: q, value: values[q]! }, r));
      }),
    );
    await until(`Frage ${q + 1} Auflösung`, all('reveal', q));
    await until('Auflösung bei der Spielleitung', () => state()?.phase === 'reveal');
    const right = sims.filter((s) => s.state!.result!.correct).length;
    const points = sims.map((s) => s.state!.result!.points).filter((p) => p > 0);
    check(accepted.every(Boolean) && right === COUNT - Math.floor(COUNT / 5), `Frage ${q + 1}: ${accepted.filter(Boolean).length} Antworten, ${right} richtig, Punkte ${Math.min(...points)}–${Math.max(...points)}, Start-Versatz ${Math.round(Math.max(...spread) - Math.min(...spread))} ms`);
    next();
    if (q < 4) {
      await until('Rangliste', () => all('leaderboard', q)() && state()?.phase === 'leaderboard');
      next();
    }
  }
  await until('Podest', all('podium', 4));
  check(leaks === 0, 'Keine Lösung vor der Auflösung übertragen');
  sims.forEach((s) => s.socket.disconnect());
  host.disconnect();
}

try {
  await run();
} catch (e) {
  check(false, (e as Error).message);
}
server.kill();
await sleep(500);
// Unter Windows endet cloudflared nicht automatisch mit seinem Elternprozess.
rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
console.log(failures.length ? `\n${failures.length} Fehler` : '\nAlles in Ordnung');
process.exit(failures.length ? 1 : 0);
