// Musik zur Statistik, komplett selbst erzeugt: Party mit Siegerehrung. Tanzbarer Beat in C-Dur, darüber
// eine Bläsermelodie, die die Fanfare weiterführt. Alle acht Takte ändert sich etwas, damit er auch über dreißig
// Seiten nicht langweilt.

const BEAT = 60 / 122;
export const BAR = BEAT * 4;
const note = (semitone: number) => 130.81 * 2 ** (semitone / 12);

/** Akkord je Takt in Halbtönen über C, Grundton zuerst */
const CHORDS = [[5, 9, 12, 16], [7, 11, 14, 19], [4, 7, 11, 14], [9, 12, 16, 19], [5, 9, 12, 16], [7, 11, 14, 19], [9, 12, 16, 19], [0, 4, 7, 11]];
/** Zupfmuster in Sechzehnteln, -1 ist eine Pause */
const PLUCKS = [
  [0, -1, 2, -1, 3, -1, 1, 2, -1, 3, -1, 2, 1, -1, 2, -1],
  [3, -1, -1, 2, -1, -1, 1, -1, 3, -1, 2, -1, -1, 1, 2, 3],
];
/** Bläsermelodie je Takt: Schlag, Länge in Schlägen, Halbton */
const CALL = [[0, 0.5, 12], [0.75, 0.25, 12], [1, 0.5, 17], [1.5, 2, 21]];
const ANSWER = [[0, 0.5, 14], [0.75, 0.25, 14], [1, 0.5, 19], [1.5, 2, 23]];
const HOOK = [
  CALL, ANSWER, [[0, 0.5, 23], [0.75, 0.25, 23], [1, 0.5, 23], [1.5, 1.25, 19], [3, 0.75, 16]], [[0, 1, 21], [1.5, 0.5, 23], [2, 1.75, 24]],
  CALL, ANSWER, [[0, 0.75, 24], [0.75, 0.75, 23], [1.5, 0.5, 21], [2, 1.75, 28]], [[0, 0.75, 28], [0.75, 0.75, 26], [1.5, 2.25, 24]],
] as [number, number, number][][];
/** Töne beim Umblättern. Sie passen zu jedem Akkord. */
const CHIME = [24, 28, 31, 36];

export interface Band {
  /** Plant den Takt mit der Nummer n ab t (Sekunden). */
  bar(n: number, t: number): void;
  /** Kurzer Akzent beim Umblättern */
  turn(t: number, forward: boolean): void;
}

export function band(ctx: BaseAudioContext, out: AudioNode): Band {
  const mix = ctx.createDynamicsCompressor();
  mix.threshold.value = -18;
  mix.ratio.value = 4;
  const master = ctx.createGain();
  master.gain.value = 0.55;
  mix.connect(master).connect(out);

  // Flächen und Bass weichen bei jedem Schlag kurz der Trommel aus, das gibt den Schwung.
  const pump = ctx.createGain();
  pump.connect(mix);
  const echo = ctx.createDelay(1);
  echo.delayTime.value = BEAT * 0.75;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.32;
  const damp = ctx.createBiquadFilter();
  damp.type = 'lowpass';
  damp.frequency.value = 2600;
  echo.connect(damp).connect(feedback).connect(echo);
  damp.connect(mix);

  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  /** Hüllkurve: schnell da, dann ausklingen */
  const envelope = (at: number, attack: number, length: number, volume: number) => {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(volume, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    return gain;
  };
  const tone = (type: OscillatorType, frequency: number, at: number, length: number, to: AudioNode, detune = 0) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = frequency;
    osc.detune.value = detune;
    osc.connect(to);
    osc.start(at);
    osc.stop(at + length);
    return osc;
  };
  const hiss = (at: number, length: number, volume: number, type: BiquadFilterType, from: number, to = from, attack = 0.002) => {
    const source = ctx.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + length);
    source.connect(filter).connect(envelope(at, attack, length, volume)).connect(mix);
    source.start(at, Math.random() * 0.5);
    source.stop(at + length);
  };
  const kick = (at: number) => {
    const gain = envelope(at, 0.003, 0.32, 0.75);
    gain.connect(mix);
    const osc = tone('sine', 120, at, 0.32, gain);
    osc.frequency.setValueAtTime(120, at);
    osc.frequency.exponentialRampToValueAtTime(46, at + 0.11);
    pump.gain.setValueAtTime(0.45, at);
    pump.gain.linearRampToValueAtTime(1, at + BEAT * 0.6);
  };
  const pluck = (semitone: number, at: number, volume: number) => {
    const gain = envelope(at, 0.004, 0.38, volume);
    gain.connect(mix);
    gain.connect(echo);
    tone('triangle', note(semitone), at, 0.38, gain);
    tone('sine', note(semitone + 12), at, 0.38, gain);
  };

  const brass = (semitone: number, at: number, length: number, volume: number) => {
    const frequency = note(semitone);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(frequency * 1.5, at);
    filter.frequency.linearRampToValueAtTime(frequency * 6, at + 0.04);
    filter.frequency.exponentialRampToValueAtTime(frequency * 2.2, at + length);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.02);
    gain.gain.setValueAtTime(volume, at + length * 0.6);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    filter.connect(gain).connect(mix);
    gain.connect(echo);
    for (const detune of [-7, 7]) tone('sawtooth', frequency, at, length, filter, detune);
  };
  /** Mehrere kurze Schläge hintereinander klingen wie viele Hände. */
  const clap = (at: number, volume: number) => {
    for (const later of [0, 0.011, 0.023]) hiss(at + later, 0.05, volume * 0.7, 'bandpass', 1500);
    hiss(at + 0.03, 0.18, volume, 'bandpass', 1900);
  };

  return {
    bar(n, t) {
      const chord = CHORDS[n % CHORDS.length]!;
      const part = Math.floor(n / 8) % 4;
      const inPart = n % 8;
      // Im dritten Teil setzt der Beat vier Takte aus, es wird nur geklatscht. Danach geht es umso kräftiger weiter.
      const calm = part === 2 && inPart < 4;
      // Die Melodie kommt nach vier Takten dazu und macht im dritten Teil Pause.
      const hook = part === 0 ? inPart >= 4 : part !== 2;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(calm ? 650 : 1100, t);
      filter.frequency.linearRampToValueAtTime(calm ? 1500 : 1700, t + BAR);
      const pad = ctx.createGain();
      pad.gain.setValueAtTime(0.0001, t);
      pad.gain.linearRampToValueAtTime(0.055, t + 0.12);
      pad.gain.setValueAtTime(0.055, t + BAR - 0.1);
      pad.gain.linearRampToValueAtTime(0.0001, t + BAR + 0.15);
      filter.connect(pad).connect(pump);
      for (const semitone of chord) for (const detune of [-8, 8]) tone('sawtooth', note(semitone), t, BAR + 0.15, filter, detune);

      PLUCKS[part % 2]!.forEach((step, i) => {
        if (step >= 0) pluck(chord[step]! + (part === 3 && i > 7 ? 24 : 12), t + (i * BEAT) / 4, i % 4 === 0 ? 0.13 : 0.09);
      });
      if (hook) {
        for (const [beat, length, semitone] of HOOK[inPart]!) {
          brass(semitone, t + beat * BEAT, length * BEAT, 0.085);
          // Beim zweiten Mal zweistimmig
          if (part === 3) brass(semitone - 12, t + beat * BEAT, length * BEAT, 0.06);
        }
      } else if (!calm) {
        for (const beat of [0, 1.5, 3]) for (const semitone of chord) brass(semitone, t + beat * BEAT, 0.3 * BEAT, 0.045);
      }
      // Auftakt zu jedem Teil und nach der Pause: ein Becken.
      if (inPart === 0 || (part === 2 && inPart === 4)) hiss(t, 1.8, 0.2, 'highpass', 5000);
      for (const beat of [1, 3]) clap(t + beat * BEAT, 0.3);
      // Trommelwirbel in den nächsten Teil
      if (inPart === 7 || (calm && inPart === 3)) {
        for (let i = 0; i < 8; i++) hiss(t + (2 + i / 4) * BEAT, 0.09, 0.1 + i * 0.025, 'bandpass', 1300 + i * 120);
      }
      if (calm) return;
      for (let beat = 0; beat < 4; beat++) {
        kick(t + beat * BEAT);
        hiss(t + (beat + 0.5) * BEAT, 0.14, 0.15, 'highpass', 7000);
        for (const late of [0.25, 0.75]) hiss(t + (beat + late) * BEAT, 0.04, 0.06, 'highpass', 9000);
      }
      // Der Bass bleibt tief, auch wenn der Akkord höher liegt.
      const root = chord[0]! > 6 ? chord[0]! - 24 : chord[0]! - 12;
      for (const [at, length] of [[0.5, 0.4], [1.5, 0.4], [2.5, 0.4], [3, 0.3], [3.5, 0.4]] as const) {
        const gain = envelope(t + at * BEAT, 0.01, length * BEAT + 0.1, 0.34);
        gain.connect(pump);
        tone('triangle', note(root), t + at * BEAT, length * BEAT + 0.1, gain);
      }
    },
    turn(t, forward) {
      hiss(t, 0.42, 0.2, 'bandpass', forward ? 500 : 3800, forward ? 3800 : 500, 0.2);
      (forward ? CHIME : [...CHIME].reverse()).forEach((semitone, i) => pluck(semitone, t + 0.1 + i * 0.055, 0.12));
    },
  };
}
