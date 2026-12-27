import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import dgram from 'node:dgram';
import { createReadStream, existsSync, mkdirSync, openAsBlob } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { Server, type Socket } from 'socket.io';
import { MAX_AVATAR_BYTES } from '../shared/avatars.ts';
import { answerSchema, joinSchema, settingsSchema } from '../shared/schema.ts';
import {
  quizProblems, recapSize,
  type ConnectionState,
  type HostToServer,
  type PlayerToServer,
  type ServerToHost,
  type ServerToPlayer,
} from '../shared/types.ts';
import { dataDir } from './dataDir.ts';
import { Game, type ChangeScope } from './game.ts';
import { importKahoot } from './kahootImport.ts';
import { checkPixabayKey, savePixabayImage, searchPixabay } from './pixabay.ts';
import { SettingsFile } from './settings.ts';
import { Storage, UserError } from './storage.ts';
import { Tunnel } from './tunnel.ts';

const APP_DIR = path.dirname(path.resolve(process.argv[1]!));
const HOST_PORT = Number(process.env.QUIZI_PORT ?? 3000);
const LOOPBACK = '127.0.0.1';
const RTT_INTERVAL_MS = 10_000;
const MAX_JOIN_ATTEMPTS = 20;
/** Als Windows-App gestartet: eigenes Fenster, kein schwarzes Fenster, das man schließen könnte. */
const APP_MODE = !!process.env.QUIZI_APP;
/** Bleibt Zeit, eine Seite neu zu laden, bevor das Programm sich beendet. */
const QUIT_AFTER_CLOSE_MS = 8000;
/** Ohne Abmeldung (Absturz, Standby) oder mitten im Spiel wird lange gewartet. */
const QUIT_AFTER_SILENCE_MS = 30 * 60 * 1000;

function openBrowser(url: string) {
  spawn('cmd', ['/c', 'start', '""', url], { windowsHide: true, stdio: 'ignore', windowsVerbatimArguments: true }).on('error', () => {});
}

/** Edge gehört zu Windows und zeigt die Seite auf Wunsch als eigenes Fenster ohne Adressleiste. */
function openWindow(origin: string, hash = '') {
  if (process.env.QUIZI_NO_OPEN) return;
  const edge = APP_MODE
    ? [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA]
        .map((dir) => dir && path.join(dir, 'Microsoft', 'Edge', 'Application', 'msedge.exe'))
        .find((file) => file && existsSync(file))
    : undefined;
  if (!edge) return openBrowser(origin + '/' + hash);
  spawn(edge, [`--app=${origin}/?app${hash}`], { detached: true, stdio: 'ignore' })
    .on('error', () => openBrowser(origin + '/' + hash))
    .unref();
}

/** Läuft schon ein Quizi, wird nur dessen Fenster geöffnet: Zwei Programme sollen nicht dieselben Dateien bearbeiten. */
async function alreadyRunning(): Promise<boolean> {
  try {
    const res = await fetch(`http://${LOOPBACK}:${HOST_PORT}/api/app`, { signal: AbortSignal.timeout(1500) });
    return res.ok && ['Quizi', 'MeinQuiz'].includes(((await res.json()) as { app?: string }).app ?? '');
  } catch {
    return false;
  }
}

/** Nimmt den Wunschport oder den nächsten freien. */
async function listen(server: http.Server, port: number, host: string): Promise<number> {
  for (let p = port; p < port + 50; p++) {
    const ok = await new Promise<boolean>((resolve, reject) => {
      const onError = (e: NodeJS.ErrnoException) => {
        server.off('listening', onListening);
        if (e.code === 'EADDRINUSE' || e.code === 'EACCES') resolve(false);
        else reject(e);
      };
      const onListening = () => {
        server.off('error', onError);
        resolve(true);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(p, host);
    });
    if (ok) return p;
  }
  throw new Error('Kein freier Port gefunden.');
}

/** Adresse der Netzwerkkarte, über die das Internet läuft. Sendet nichts. */
function lanAddress(): Promise<string | undefined> {
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    socket.once('error', () => {
      socket.close();
      resolve(undefined);
    });
    socket.connect(53, '1.1.1.1', () => {
      const { address } = socket.address();
      socket.close();
      resolve(address === '0.0.0.0' ? undefined : address);
    });
  });
}

function errorHandler(err: unknown, _req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) return next(err);
  if (err instanceof UserError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const status = (err as { status?: number })?.status;
  if (status && status >= 400 && status < 500) {
    res.status(status).json({ error: status === 404 ? 'Nicht gefunden.' : 'Ungültige Anfrage.' });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Unerwarteter Fehler. Versuche es noch einmal.' });
}

function baseApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    // YouTube verlangt einen Referrer, deshalb nicht "no-referrer".
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  return app;
}

async function main() {
  /** Doppelklick auf eine .quiz-Datei */
  const quizFile = process.argv[2];
  const imported = (ok: boolean) => (ok ? '#/importiert' : '#/import-fehler');

  if (await alreadyRunning()) {
    console.log('Quizi läuft bereits. Das vorhandene Programm wird geöffnet.');
    const origin = `http://localhost:${HOST_PORT}`;
    if (!quizFile) return openWindow(origin);
    const ok = await openAsBlob(quizFile)
      .then((body) => fetch(`http://${LOOPBACK}:${HOST_PORT}/api/import`, { method: 'POST', body }))
      .then((res) => res.ok, () => false);
    return openWindow(origin, imported(ok));
  }

  const DATA_DIR = process.env.QUIZI_DATA ?? dataDir(process.env.APPDATA ?? path.join(os.homedir(), '.config'));
  mkdirSync(DATA_DIR, { recursive: true });
  const storage = new Storage(DATA_DIR);
  await storage.init();
  const settings = new SettingsFile(DATA_DIR);
  await settings.load();

  const nonce = randomUUID();
  let game: Game | null = null;
  const lan: ConnectionState['lan'] = { enabled: false };

  const sendPicture = (req: Request, res: Response) => {
    const picture = game?.picture(req.path);
    if (!picture) return void res.status(404).end();
    res.type('image/jpeg').set('Cache-Control', 'private, max-age=3600').send(picture);
  };

  // ---------- Spieler (über Tunnel und WLAN erreichbar) ----------

  const playerApp = baseApp();
  playerApp.get('/health', (_req, res) => {
    res.type('text/plain').set('Cache-Control', 'no-store').send(nonce);
  });
  playerApp.get('/media/:token', (req, res, next) => {
    const file = game?.mediaFile(req.params.token);
    if (!game || !file) {
      res.status(404).end();
      return;
    }
    // Schlüssel sind zufällig und gelten nur für diese Frage, Zwischenspeichern ist daher unbedenklich.
    res.sendFile(storage.mediaPath(game.quiz.id, file), { maxAge: '1h', immutable: true, dotfiles: 'allow' }, (e) => {
      if (e && !res.headersSent) next(e);
    });
  });
  playerApp.get('/avatar/:file', sendPicture);
  // Der Schlüssel wird geprüft, bevor der Server das Bild überhaupt annimmt.
  playerApp.post(
    '/avatar',
    (req, res, next) => {
      if (game?.playerByToken(req.get('X-Player') ?? '')) next();
      else res.status(403).end();
    },
    express.raw({ type: 'image/jpeg', limit: MAX_AVATAR_BYTES }),
    (req, res) => {
      const id = game?.playerByToken(req.get('X-Player') ?? '');
      const ok = !!id && Buffer.isBuffer(req.body) && !!game?.setAvatar(id, req.body);
      res.status(ok ? 204 : 400).end();
    },
  );
  playerApp.use(express.static(path.join(APP_DIR, 'player'), { maxAge: 0 }));
  playerApp.use((_req, res) => void res.status(404).type('text/plain').send('Nicht gefunden'));
  playerApp.use(errorHandler);

  const playerServer = http.createServer(playerApp);
  const playerIo = new Server<PlayerToServer, ServerToPlayer>(playerServer, {
    maxHttpBufferSize: 10_000,
    pingInterval: 10_000,
    pingTimeout: 15_000,
    serveClient: false,
  });
  const playerPort = await listen(playerServer, HOST_PORT + 1, LOOPBACK);

  const sendPlayer = (id: string) => {
    const state = game?.playerState(id);
    if (state) playerIo.to(id).emit('state', state);
  };

  playerIo.on('connection', (socket) => {
    let joined: { game: Game; playerId: string } | undefined;
    let attempts = 0;

    const measure = async () => {
      if (!joined) return;
      const start = performance.now();
      try {
        await socket.timeout(3000).emitWithAck('rtt');
        joined.game.addRtt(joined.playerId, performance.now() - start);
      } catch {
        /* Messung ausgelassen */
      }
    };
    const rttTimer = setInterval(measure, RTT_INTERVAL_MS);

    socket.on('join', (data, reply) => {
      if (typeof reply !== 'function') return;
      const parsed = joinSchema.safeParse(data);
      if (!parsed.success) return reply({ ok: false, error: 'Ungültige Eingabe.' });
      if (++attempts > MAX_JOIN_ATTEMPTS) return void socket.disconnect(true);
      if (!game || parsed.data.pin.replace(/\s/g, '') !== game.pin) {
        return reply({ ok: false, error: 'Zu dieser PIN läuft gerade kein Spiel.' });
      }
      if (joined?.game === game) return reply({ ok: false, error: 'Du bist schon dabei.' });
      const result = game.join(parsed.data, socket.id);
      if (!result.ok) return reply(result);
      attempts = 0;
      joined = { game, playerId: result.playerId };
      void socket.join(result.playerId);
      reply({ ok: true, token: result.token });
      sendPlayer(result.playerId);
      void measure().then(measure).then(measure);
    });

    socket.on('avatar', (key, reply) => {
      if (typeof reply === 'function') reply(typeof key === 'string' && !!joined && joined.game === game && game.setAvatar(joined.playerId, key));
    });

    socket.on('ready', (questionIndex) => {
      if (joined?.game === game) joined?.game.ready(joined.playerId, questionIndex);
    });

    socket.on('answer', (data, reply) => {
      if (typeof reply !== 'function') return;
      const parsed = answerSchema.safeParse(data);
      reply(
        !!parsed.success &&
          !!joined &&
          joined.game === game &&
          game.answer(joined.playerId, parsed.data.questionIndex, parsed.data.value),
      );
    });

    socket.on('disconnect', () => {
      clearInterval(rttTimer);
      joined?.game.leave(joined.playerId, socket.id);
    });
  });

  // ---------- Spielleitung (nur dieser PC) ----------

  const hostApp = baseApp();
  const hostServer = http.createServer(hostApp);
  let hostPort = 0;
  // Tunnel und fremde Webseiten dürfen hier nichts: Host und Origin müssen auf diesen PC zeigen.
  const localRequest = (req: http.IncomingMessage) => {
    const hosts = [`localhost:${hostPort}`, `${LOOPBACK}:${hostPort}`];
    const origin = req.headers.origin;
    return hosts.includes(req.headers.host ?? '') && (!origin || hosts.some((h) => origin === `http://${h}`));
  };
  hostApp.use((req, res, next) => {
    if (localRequest(req)) next();
    else res.status(403).type('text/plain').send('Nur auf diesem PC erreichbar.');
  });

  const hostIo = new Server<HostToServer, ServerToHost>(hostServer, {
    allowRequest: (req, done) => done(null, localRequest(req)),
    serveClient: false,
  });

  const connection = (): ConnectionState => ({ tunnel: tunnel.state, lan });
  const sendConnection = () => hostIo.emit('connection', connection());
  const sendHost = () => hostIo.emit('state', game?.hostState() ?? null);

  const tunnel = new Tunnel({
    exe: process.env.QUIZI_CLOUDFLARED ?? path.join(APP_DIR, '..', 'tools', 'cloudflared.exe'),
    configFile: path.join(DATA_DIR, 'cloudflared.yml'),
    port: playerPort,
    nonce,
    onChange: sendConnection,
  });

  function endGame() {
    if (!game) return;
    game.stop();
    game = null;
    playerIo.emit('gone', 'ended');
    sendHost();
  }

  // ---------- WLAN-Freigabe ----------

  let lanServer: http.Server | undefined;
  async function setLan(enabled: boolean) {
    if (enabled === lan.enabled) return;
    if (!enabled) {
      lanServer?.close();
      lanServer?.closeAllConnections();
      lanServer = undefined;
      Object.assign(lan, { enabled: false, url: undefined, message: undefined });
      return sendConnection();
    }
    const address = await lanAddress();
    if (!address) {
      lan.message = 'Es wurde kein Netzwerk gefunden.';
      return sendConnection();
    }
    lanServer = http.createServer(playerApp);
    playerIo.attach(lanServer);
    const port = await listen(lanServer, playerPort, address);
    Object.assign(lan, { enabled: true, url: `http://${address}:${port}`, message: undefined });
    sendConnection();
  }

  // ---------- Beenden, wenn das letzte Fenster zu ist ----------

  let quitTimer: NodeJS.Timeout | undefined;
  const playing = () => !!game && game.phase !== 'podium';
  const quitUnlessReopened = (ms: number) => {
    if (!APP_MODE) return;
    clearTimeout(quitTimer);
    quitTimer = setTimeout(() => {
      quitTimer = undefined;
      if (hostIo.of('/').sockets.size === 0) shutdown();
    }, ms);
  };

  hostIo.on('connection', (socket: Socket<HostToServer, ServerToHost>) => {
    clearTimeout(quitTimer);
    quitTimer = undefined;
    socket.on('disconnect', () => {
      if (!quitTimer && hostIo.of('/').sockets.size === 0) quitUnlessReopened(QUIT_AFTER_SILENCE_MS);
    });
    socket.emit('connection', connection());
    socket.emit('state', game?.hostState() ?? null);

    socket.on('create', async (data, reply) => {
      try {
        if (game && game.phase !== 'podium') throw new UserError('Es läuft bereits ein Spiel. Beende es zuerst.');
        const quiz = await storage.get(data.quizId);
        const problems = quizProblems(quiz);
        if (problems.length > 0) throw new UserError(problems.join('\n'));
        endGame();
        const created: Game = new Game(quiz, data.mode === 'full' ? 'full' : 'classic', {
          onChange(scope: ChangeScope) {
            if (game !== created) return;
            if (scope === 'host') return void sendHost();
            if (typeof scope === 'object') return sendPlayer(scope.player);
            sendHost();
            for (const p of created.hostState().players) sendPlayer(p.id);
          },
          onKick(playerId) {
            playerIo.to(playerId).emit('gone', 'kicked');
            playerIo.in(playerId).disconnectSockets(false);
          },
        });
        created.recap = recapSize(data.recap);
        game = created;
        sendHost();
        reply({ ok: true });
      } catch (e) {
        if (!(e instanceof UserError)) console.error(e);
        reply({ ok: false, error: e instanceof UserError ? e.message : 'Das Spiel konnte nicht starten.' });
      }
    });

    socket.on('action', (a) => {
      if (!game) return;
      if (a.type === 'next') game.next(a.phase, a.questionIndex);
      else if (a.type === 'skip') game.skip(a.phase, a.questionIndex);
      else if (a.type === 'kick') game.kick(a.playerId);
      else if (a.type === 'lock') game.setLocked(!!a.locked);
      else if (a.type === 'mode') game.setMode(a.mode === 'full' ? 'full' : 'classic');
      else if (a.type === 'recap') game.setRecap(recapSize(a.recap));
      else if (a.type === 'end') endGame();
    });

    socket.on('restartTunnel', () => {
      if (game) game.allowReclaim = true;
      tunnel.start();
    });
    socket.on('setLan', (enabled) => {
      // Unter der neuen Adresse kennt der Browser den Schlüssel nicht mehr, der Name muss genügen.
      if (game && enabled) game.allowReclaim = true;
      setLan(!!enabled).catch((e) => {
        console.error(e);
        lan.message = 'Die WLAN-Freigabe ist fehlgeschlagen.';
        sendConnection();
      });
    });
  });

  // ---------- API ----------

  const api = express.Router();
  api.get('/app', (_req, res) => {
    // Hier fragt ein zweiter Start nach. Gleich kommt also ein neues Fenster.
    if (quitTimer) quitUnlessReopened(QUIT_AFTER_SILENCE_MS);
    res.json({ app: 'Quizi' });
  });
  api.post('/window-closed', (_req, res) => {
    quitUnlessReopened(playing() ? QUIT_AFTER_SILENCE_MS : QUIT_AFTER_CLOSE_MS);
    res.status(204).end();
  });
  api.post('/open-browser', (_req, res) => {
    openBrowser(`http://localhost:${hostPort}`);
    res.json({ ok: true });
  });
  api.get('/quizzes', async (_req, res) => void res.json(await storage.list()));
  api.post('/quizzes', async (_req, res) => void res.json(await storage.create()));
  api.post('/import', async (req, res) => void res.json(await storage.import(req)));
  api.post('/import-kahoot', express.json(), async (req, res) => {
    res.json(await importKahoot(storage, String(req.body?.link ?? '')));
  });
  api.get('/settings', (_req, res) => void res.set('Cache-Control', 'no-store').json(settings.current));
  api.put('/settings', express.json(), async (req, res) => {
    const next = settingsSchema.safeParse(req.body);
    if (next.success && next.data.pixabay.key && next.data.pixabay.key !== settings.current.pixabay.key) await checkPixabayKey(next.data.pixabay.key);
    res.json(await settings.save(req.body));
  });
  api.get('/pixabay', async (req, res) => {
    const { enabled, key } = settings.current.pixabay;
    if (!enabled || !key) throw new UserError('Die Bildersuche ist ausgeschaltet.');
    const page = Math.min(20, Math.max(1, Math.floor(Number(req.query.page)) || 1));
    res.json(await searchPixabay(key, String(req.query.q ?? ''), page, req.query.wide === '1'));
  });
  api.post('/quizzes/:id/pixabay', express.json(), async (req, res) => {
    res.json({ file: await savePixabayImage(storage, req.params.id, String(req.body?.url ?? '')) });
  });
  api.post('/open-folder', (_req, res) => {
    spawn('explorer.exe', [storage.root], { stdio: 'ignore' }).on('error', () => {});
    res.json({ ok: true });
  });
  api.get('/quizzes/:id', async (req, res) => void res.json(await storage.get(req.params.id)));
  api.put('/quizzes/:id', express.json({ limit: '5mb' }), async (req, res) => {
    res.json(await storage.save(req.params.id, req.body));
  });
  api.delete('/quizzes/:id', async (req, res) => {
    if (game?.quiz.id === req.params.id) throw new UserError('Dieses Quiz wird gerade gespielt.');
    await storage.remove(req.params.id);
    res.json({ ok: true });
  });
  api.post('/quizzes/:id/duplicate', async (req, res) => void res.json(await storage.duplicate(req.params.id)));
  api.get('/quizzes/:id/export', async (req, res) => {
    const { name, stream } = await storage.export(req.params.id);
    res.attachment(name).type('application/zip');
    stream.on('error', (e) => res.destroy(e as Error)).pipe(res);
  });
  api.post('/quizzes/:id/media', async (req, res) => {
    res.json({ file: await storage.addMedia(req.params.id, req.headers['content-type'] ?? '', req) });
  });
  api.get('/quizzes/:id/media/:file', (req, res, next) => {
    res.sendFile(storage.mediaPath(req.params.id, req.params.file), { maxAge: '1d', dotfiles: 'allow' }, (e) => {
      if (e && !res.headersSent) next(e);
    });
  });
  api.use((_req, res) => void res.status(404).json({ error: 'Nicht gefunden.' }));

  hostApp.use('/api', api);
  hostApp.get('/avatar/:file', sendPicture);
  hostApp.use(express.static(path.join(APP_DIR, 'host'), { maxAge: 0 }));
  hostApp.use(errorHandler);

  hostPort = await listen(hostServer, HOST_PORT === playerPort ? HOST_PORT + 2 : HOST_PORT, LOOPBACK);

  // ---------- Start und Ende ----------

  const shutdown = () => {
    tunnel.stop();
    process.exit(0);
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const) process.on(signal, shutdown);
  process.on('exit', () => tunnel.stop());

  if (!process.env.QUIZI_NO_TUNNEL) tunnel.start();

  const url = `http://localhost:${hostPort}`;
  console.log(`\n  Quizi läuft.\n\n  Spielleitung:  ${url}\n  Quizze:        ${storage.root}\n\n  Zum Beenden dieses Fenster schließen.\n`);
  quitUnlessReopened(QUIT_AFTER_SILENCE_MS);
  if (!quizFile) return openWindow(url);
  const ok = await storage.import(createReadStream(quizFile)).then(() => true, (e) => {
    console.error('Quiz-Datei nicht lesbar:', (e as Error).message);
    return false;
  });
  openWindow(url, imported(ok));
}

main().catch((e) => {
  console.error('Quizi konnte nicht starten:', e);
  process.exit(1);
});
