import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import type { TunnelState } from '../shared/types.ts';

const { spawn } = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock('node:child_process', () => ({ spawn }));
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { Tunnel } from '../server/tunnel.ts';

const dir = mkdtempSync(path.join(os.tmpdir(), 'quizi-tunnel-'));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('erklärt, wenn Cloudflare zu viele Anfragen ablehnt', async () => {
  const exe = path.join(dir, 'cloudflared.exe');
  writeFileSync(exe, '');
  const child = Object.assign(new EventEmitter(), { stderr: new PassThrough(), kill: vi.fn() });
  spawn.mockReturnValue(child);
  const states: TunnelState[] = [];
  const tunnel = new Tunnel({ exe, configFile: path.join(dir, 'c.yml'), port: 1, nonce: 'n', onChange: (s) => states.push(s) });
  tunnel.start();
  child.stderr.write('quick tunnel provisioning failed with status 429');
  await new Promise((r) => setTimeout(r, 20));
  child.emit('exit', 1);
  expect(states.map((s) => s.status)).toEqual(['starting', 'error']);
  expect(tunnel.state.message).toContain('zu viele');
});