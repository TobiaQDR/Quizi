import { spawn, type ChildProcess } from 'node:child_process';
import { Resolver } from 'node:dns/promises';
import { existsSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import type { TunnelState } from '../shared/types.ts';

const URL_PATTERN = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/;
const START_TIMEOUT_MS = 45_000;
const VERIFY_TIMEOUT_MS = 75_000;
/** Manche Netze sperren fremde DNS-Server, dann zusätzlich den normalen Weg versuchen. */
const SYSTEM_DNS_AFTER_MS = 50_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const resolverFor = (servers?: string[]) => {
  const resolver = new Resolver({ timeout: 2000, tries: 1 });
  if (servers) resolver.setServers(servers);
  return resolver;
};

/**
 * Fragt direkt Cloudflares zuständige Nameserver. Normale DNS-Server (auch der im Router)
 * merken sich "Name unbekannt" 60 Sekunden lang. Würden wir oder ein Handy dort zu früh
 * fragen, käme danach niemand im selben Netz auf den Link.
 */
async function authoritativeAddress(host: string): Promise<string | undefined> {
  const names = await resolverFor().resolveNs('trycloudflare.com');
  const servers = (await Promise.all(names.map((n) => resolverFor().resolve4(n).catch(() => [])))).flat();
  let address: string | undefined;
  let missing = false;
  await Promise.all(
    servers.map(async (server) => {
      try {
        address = (await resolverFor([server]).resolve4(host))[0] ?? address;
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (code === 'ENOTFOUND' || code === 'ENODATA') missing = true;
      }
    }),
  );
  return missing ? undefined : address;
}

async function healthViaNameservers(url: string, nonce: string): Promise<boolean> {
  try {
    const address = await authoritativeAddress(new URL(url).hostname);
    if (!address) return false;
    return await new Promise<boolean>((resolve) => {
      const req = https.get(
        `${url}/health`,
        {
          agent: false,
          timeout: 5000,
          lookup: (_host, options, done) =>
            options.all ? done(null, [{ address, family: 4 }]) : done(null, address, 4),
        },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => (body = (body + chunk).slice(0, 200)));
          res.on('end', () => resolve(res.statusCode === 200 && body === nonce));
          res.on('error', () => resolve(false));
        },
      );
      req.on('timeout', () => req.destroy());
      req.on('error', () => resolve(false));
    });
  } catch {
    return false;
  }
}

async function healthViaSystem(url: string, nonce: string): Promise<boolean> {
  try {
    const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(5000) });
    return res.ok && (await res.text()) === nonce;
  } catch {
    return false;
  }
}

export class Tunnel {
  state: TunnelState = { status: 'off' };
  private child?: ChildProcess;
  /** Erhöht sich bei jedem Start, damit Reste eines alten Laufs nichts mehr ändern. */
  private run = 0;
  private readonly exe: string;
  private readonly configFile: string;
  private readonly port: number;
  private readonly nonce: string;
  private readonly onChange: (state: TunnelState) => void;

  constructor(opts: {
    exe: string;
    configFile: string;
    port: number;
    /** Zufallswert, den /health liefert. Beweist, dass der Link wirklich bei uns ankommt. */
    nonce: string;
    onChange: (state: TunnelState) => void;
  }) {
    this.exe = opts.exe;
    this.configFile = opts.configFile;
    this.port = opts.port;
    this.nonce = opts.nonce;
    this.onChange = opts.onChange;
  }

  private set(state: TunnelState) {
    this.state = state;
    this.onChange(state);
  }

  start() {
    this.stop();
    const run = ++this.run;
    if (!existsSync(this.exe)) {
      this.set({ status: 'error', message: 'cloudflared.exe fehlt im Programmordner.' });
      return;
    }
    this.set({ status: 'starting' });
    // Eigene Konfigurationsdatei, damit eine vorhandene ~/.cloudflared/config.yml nicht stört.
    writeFileSync(this.configFile, 'no-autoupdate: true\n');
    const child = spawn(
      this.exe,
      ['tunnel', '--config', this.configFile, '--no-autoupdate', '--url', `http://127.0.0.1:${this.port}`],
      { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] },
    );
    this.child = child;

    let url: string | undefined;
    let registered = false;
    let verifying = false;
    let tail = '';
    const timeout = setTimeout(() => {
      if (run !== this.run || verifying) return;
      this.stop();
      this.set({ status: 'error', message: 'Keine Verbindung ins Internet.' });
    }, START_TIMEOUT_MS);

    child.stderr!.setEncoding('utf8');
    child.stderr!.on('data', (chunk: string) => {
      if (run !== this.run) return;
      tail = (tail + chunk).slice(-4000);
      url ??= tail.match(URL_PATTERN)?.[0];
      registered ||= tail.includes('Registered tunnel connection');
      if (url && registered && !verifying) {
        verifying = true;
        clearTimeout(timeout);
        void this.verify(url, run);
      }
    });
    const ended = (message: string) => {
      clearTimeout(timeout);
      if (run !== this.run) return;
      this.child = undefined;
      this.set({ status: 'error', message });
    };
    child.on('error', (e) => ended(`cloudflared konnte nicht starten: ${e.message}`));
    child.on('exit', () => {
      if (run === this.run) console.error(tail);
      ended(
        tail.includes('status 429')
          ? 'Cloudflare blockt gerade neue Links (zu viele Anfragen). Später erneut versuchen.'
          : 'Verbindung zu Cloudflare beendet.',
      );
    });
  }

  private async verify(url: string, run: number) {
    const start = Date.now();
    let successes = 0;
    while (run === this.run && Date.now() - start < VERIFY_TIMEOUT_MS) {
      await sleep(1000);
      successes = (await healthViaNameservers(url, this.nonce)) ? successes + 1 : 0;
      if (
        successes >= 2 ||
        (successes === 0 && Date.now() - start > SYSTEM_DNS_AFTER_MS && (await healthViaSystem(url, this.nonce)))
      ) {
        // Etwas Vorsprung, bis der Name weltweit verteilt ist.
        await sleep(2000);
        if (run === this.run) this.set({ status: 'ready', url });
        return;
      }
    }
    if (run === this.run) {
      this.set({
        status: 'ready',
        url,
        message: 'Link ungeprüft, bitte kurz mit dem Handy testen.',
      });
    }
  }

  stop() {
    this.run++;
    this.child?.kill();
    this.child = undefined;
    this.state = { status: 'off' };
  }
}
