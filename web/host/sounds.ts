import type { Timeline } from '../../shared/ceremony.ts';
import { compose } from './ceremonySound.ts';
import { band, BAR, type Band } from './recapSound.ts';

// Kleine, selbst erzeugte Klänge. Keine Audiodateien nötig.
let context: AudioContext | undefined;
/** Lautstärke der laufenden Musik (Siegerehrung oder Statistik), damit der Tonknopf auch mittendrin wirkt. */
let show: GainNode | undefined;

export const sound = {
  get muted() {
    return localStorage.getItem('muted') === '1';
  },
  set muted(value: boolean) {
    localStorage.setItem('muted', value ? '1' : '0');
    if (context) show?.gain.setTargetAtTime(value ? 0 : 1, context.currentTime, 0.02);
  },
};

function tone(frequency: number, at: number, length: number, volume: number, type: OscillatorType = 'sine') {
  if (sound.muted) return;
  context ??= new AudioContext();
  void context.resume();
  const start = context.currentTime + at;
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = type;
  osc.frequency.value = frequency;
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(context.destination);
  osc.start(start);
  osc.stop(start + length);
}

export const playJoin = () => tone(660, 0, 0.15, 0.08);
export const playTick = () => tone(880, 0, 0.09, 0.12, 'triangle');
export const playEnd = () => {
  tone(294, 0, 0.9, 0.2);
  tone(440, 0, 0.7, 0.1);
};

/** Öffnet einen eigenen Kanal für Musik. `begin` läuft, sobald der Browser Ton erlaubt, `late` Sekunden nach dem Aufruf. */
function startMusic(begin: (ctx: AudioContext, out: GainNode, late: number) => void): () => void {
  context ??= new AudioContext();
  const ctx = context;
  const out = ctx.createGain();
  const asked = performance.now();
  let stopped = false;
  void ctx.resume().then(() => {
    if (stopped) return;
    out.gain.value = sound.muted ? 0 : 1;
    out.connect(ctx.destination);
    show = out;
    begin(ctx, out, (performance.now() - asked) / 1000);
  });
  return () => {
    stopped = true;
    if (show === out) show = undefined;
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
    setTimeout(() => out.disconnect(), 600);
  };
}

/** Startet die Musik zur Siegerehrung. Zurück kommt eine Funktion, die sie beendet. */
export function startCeremony(timeline: Timeline): () => void {
  return startMusic((ctx, out, late) => {
    // Nach einem Neuladen gibt der Browser den Ton erst beim nächsten Klick frei. Dann wäre er zu spät.
    if (late <= 0.25) compose(ctx, out, timeline, ctx.currentTime - late);
  });
}

/** So weit im Voraus wird geplant. Auch ein gedrosselter Hintergrund-Tab kommt so nicht aus dem Takt. */
const AHEAD = 2.5;

/** Startet die Musik zur Statistik. Sie läuft, bis `stop` aufgerufen wird. */
export function startRecapMusic(): { turn(forward: boolean): void; stop(): void } {
  let playing: { ctx: AudioContext; band: Band } | undefined;
  let timer: number | undefined;
  const silence = startMusic((ctx, out) => {
    playing = { ctx, band: band(ctx, out) };
    let bar = 0;
    let next = ctx.currentTime + 0.1;
    const plan = () => {
      // Nach dem Standby des PCs nicht alle verpassten Takte nachholen.
      if (next < ctx.currentTime) next = ctx.currentTime + 0.1;
      for (; next < ctx.currentTime + AHEAD; next += BAR) playing!.band.bar(bar++, next);
    };
    plan();
    timer = window.setInterval(plan, 500);
  });
  return {
    turn: (forward) => playing?.band.turn(playing.ctx.currentTime, forward),
    stop() {
      clearInterval(timer);
      silence();
    },
  };
}
