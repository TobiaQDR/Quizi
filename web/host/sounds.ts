import type { Timeline } from '../../shared/ceremony.ts';
import { compose } from './ceremonySound.ts';

// Kleine, selbst erzeugte Klänge. Keine Audiodateien nötig.
let context: AudioContext | undefined;
/** Lautstärke der laufenden Siegerehrung, damit der Tonknopf auch mittendrin wirkt. */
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

/** Startet die Musik zur Siegerehrung. Zurück kommt eine Funktion, die sie beendet. */
export function startCeremony(timeline: Timeline): () => void {
  context ??= new AudioContext();
  const ctx = context;
  const out = ctx.createGain();
  const asked = performance.now();
  let stopped = false;
  void ctx.resume().then(() => {
    // Nach einem Neuladen gibt der Browser den Ton erst beim nächsten Klick frei. Dann wäre er zu spät.
    const late = (performance.now() - asked) / 1000;
    if (stopped || late > 0.25) return;
    out.gain.value = sound.muted ? 0 : 1;
    out.connect(ctx.destination);
    show = out;
    compose(ctx, out, timeline, ctx.currentTime - late);
  });
  return () => {
    stopped = true;
    if (show !== out) return;
    show = undefined;
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
    setTimeout(() => out.disconnect(), 600);
  };
}
