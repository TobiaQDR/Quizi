import type { Timeline } from '../../shared/ceremony.ts';

// Musik zur Siegerehrung, komplett selbst erzeugt: Trommelwirbel, Herzschlag und ein steigender Klang,
// bei jedem Stopp ein Schlag, vor der Entscheidung Stille, zum Schluss Beckenschlag und Fanfare.

const note = (semitone: number, base = 220) => base * 2 ** (semitone / 12);

/** Plant die ganze Musik ab `t0` (Sekunden) auf einmal, dadurch bleibt sie genau im Takt der Balken. */
export function compose(ctx: BaseAudioContext, out: AudioNode, { stops, duel, silence }: Timeline, t0: number) {
  const mix = ctx.createDynamicsCompressor();
  mix.threshold.value = -14;
  mix.ratio.value = 6;
  const master = ctx.createGain();
  master.gain.value = 0.7;
  mix.connect(master).connect(out);

  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  const hiss = (at: number, length: number, volume: number, type: BiquadFilterType, frequency: number, to: AudioNode = mix) => {
    const source = ctx.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(filter).connect(gain).connect(to);
    source.start(at, Math.random());
    source.stop(at + length);
  };
  const drum = (at: number, from: number, to: number, length: number, volume: number) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + length * 0.4);
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(mix);
    osc.start(at);
    osc.stop(at + length);
  };
  const brass = (frequency: number, at: number, length: number, volume: number) => {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(frequency * 1.5, at);
    filter.frequency.linearRampToValueAtTime(frequency * 6, at + 0.05);
    filter.frequency.exponentialRampToValueAtTime(frequency * 2, at + length);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.025);
    gain.gain.setValueAtTime(volume, at + length * 0.55);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    filter.connect(gain).connect(mix);
    for (const detune of [-7, 7]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = frequency;
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start(at);
      osc.stop(at + length);
    }
  };

  const at = stops.map((s) => t0 + s.at / 1000);
  const quiet = t0 + silence / 1000;
  const end = at.at(-1)!;
  const start = t0 + 0.25;
  const progress = (t: number) => Math.min(1, Math.max(0, (t - start) / (quiet - start)));

  // Spannungsbett: wird lauter, höher und schneller und bricht dann schlagartig ab.
  const bed = ctx.createGain();
  bed.gain.setValueAtTime(0.0001, start);
  bed.gain.exponentialRampToValueAtTime(0.6, start + 0.6);
  bed.gain.linearRampToValueAtTime(1.7, quiet);
  bed.gain.linearRampToValueAtTime(0, quiet + 0.04);
  bed.connect(mix);

  let left = false;
  for (let t = start; t < quiet; t += 1 / (15 + 7 * progress(t))) {
    left = !left;
    hiss(t, 0.07, (left ? 0.3 : 0.22) * (0.85 + Math.random() * 0.3), 'bandpass', 1500 + 1400 * progress(t), bed);
  }
  for (let t = start; t < quiet; t += 0.95 - 0.55 * progress(t)) {
    drum(t, 95, 48, 0.28, 0.3 + 0.25 * progress(t));
    if (t + 0.16 < quiet) drum(t + 0.16, 80, 45, 0.2, 0.2 + 0.15 * progress(t));
  }
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 4;
  filter.frequency.setValueAtTime(260, start);
  filter.frequency.exponentialRampToValueAtTime(3200, quiet);
  const riser = ctx.createGain();
  riser.gain.value = 0.05;
  filter.connect(riser).connect(bed);
  // Grundton, Tritonus und Oktave reiben sich und wollen aufgelöst werden.
  for (const [semitone, detune] of [[-12, 0], [-12, 9], [-6, 0], [0, -6]] as const) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.detune.value = detune;
    osc.frequency.setValueAtTime(note(semitone), start);
    osc.frequency.exponentialRampToValueAtTime(note(semitone + 12), quiet);
    osc.connect(filter);
    osc.start(start);
    osc.stop(quiet + 0.05);
  }

  // Jeder stehende Balken bekommt einen Schlag, einen Halbton höher als der vorige.
  at.slice(0, -1).forEach((t, i) => {
    const big = i === duel;
    drum(t, 150, 42, big ? 1.1 : 0.7, big ? 0.9 : 0.65);
    hiss(t, big ? 0.5 : 0.25, 0.25, 'lowpass', 1800);
    for (const semitone of [0, 3, 7]) brass(note(semitone + i), t, big ? 0.7 : 0.4, big ? 0.09 : 0.065);
  });

  // Nur noch einer steigt: ein Wirbel saust nach oben.
  if (duel < stops.length - 1) {
    for (let t = at[duel]! + 0.35; t < end - 0.05; t += 0.045) hiss(t, 0.06, 0.06 + 0.3 * ((t - at[duel]!) / (end - at[duel]!)), 'bandpass', 2600);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(196, at[duel]! + 0.35);
    osc.frequency.exponentialRampToValueAtTime(784, end);
    gain.gain.setValueAtTime(0.0001, at[duel]! + 0.35);
    gain.gain.exponentialRampToValueAtTime(0.16, end - 0.05);
    gain.gain.linearRampToValueAtTime(0, end);
    osc.connect(gain).connect(mix);
    osc.start(at[duel]! + 0.35);
    osc.stop(end);
  }

  // Auflösung in C-Dur.
  drum(end, 160, 38, 1.5, 1);
  hiss(end, 2.6, 0.3, 'highpass', 5000);
  const C = note(3);
  const chord = (when: number, length: number, volume: number, ...semitones: number[]) => semitones.forEach((s) => brass(note(s, C), when, length, volume));
  chord(end, 0.2, 0.09, 0, 4, 7);
  chord(end + 0.22, 0.12, 0.08, 0, 4, 7);
  chord(end + 0.36, 0.12, 0.08, 0, 4, 7);
  chord(end + 0.5, 0.42, 0.09, 5, 9, 12);
  chord(end + 0.95, 0.24, 0.09, 7, 11, 14);
  chord(end + 1.2, 2, 0.09, -12, 7, 12, 16);
  drum(end + 1.2, 140, 40, 1.2, 0.8);
  hiss(end + 1.2, 2.2, 0.22, 'highpass', 6000);
}
