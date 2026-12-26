// Ablauf der Siegerehrung. Alle Balken steigen gemeinsam, der niedrigste Punktestand bleibt zuerst stehen.
// Die Dauer hängt nur von der Spielerzahl ab, damit die Handys genauso lange warten können.

export const MAX_BARS = 8;
const LEAD = 900;
/** Kurz bevor sich das Finale entscheidet, steht alles still. */
const HOLD = 650;

/** Zeitpunkte in ms, zu denen die Balken stehen bleiben, vom letzten gezeigten Platz bis zum ersten. */
export function stopTimes(playerCount: number): number[] {
  const n = Math.min(MAX_BARS, playerCount);
  let at = LEAD;
  return Array.from({ length: n }, (_, k) => {
    const duel = k === n - 2 || n === 1;
    return (at += duel ? 3400 : k === n - 1 ? 1700 : k === 0 ? 2200 : 1400);
  });
}

/** Dann steht der erste Platz fest. */
export const ceremonyLength = (playerCount: number) => stopTimes(playerCount).at(-1) ?? 0;

export interface Stop {
  at: number;
  score: number;
}

export interface Timeline {
  /** Aufsteigend. Gleiche Punktzahlen bleiben gemeinsam stehen. */
  stops: Stop[];
  /** Stelle in `stops`, vor der Bild und Ton den Atem anhalten. */
  duel: number;
  /** Ab hier herrscht Stille bis zu `stops[duel].at`. */
  silence: number;
  /** Punktzahl, bis zu der die Balken zum Zeitpunkt t gestiegen sind. */
  level(t: number): number;
}

export function timeline(scores: number[]): Timeline {
  const sorted = [...scores].sort((a, b) => a - b).slice(-MAX_BARS);
  const best = sorted.at(-1) ?? 0;
  const stops: Stop[] = [];
  stopTimes(sorted.length).forEach((time, k) => {
    const score = sorted[k]!;
    // Ohne Punkte gibt es nichts zu steigen, dieser Balken bleibt gleich unten.
    const at = score === 0 && best > 0 ? LEAD : time;
    if (stops.at(-1)?.score === score) stops.at(-1)!.at = at;
    else stops.push({ at, score });
  });
  const last = stops.length - 1;
  const duel = last > 0 && stops[last - 1]!.score > 0 ? last - 1 : last;
  const silence = (stops[duel]?.at ?? 0) - HOLD;
  return {
    stops,
    duel,
    silence,
    level(t) {
      const i = stops.findIndex((s) => t < s.at);
      if (i < 0) return best;
      const from = stops[i - 1] ?? { at: LEAD, score: 0 };
      const end = i === duel ? silence : stops[i]!.at;
      const p = Math.min(1, Math.max(0, (t - from.at) / (end - from.at)));
      return from.score + (stops[i]!.score - from.score) * (0.5 * p + 0.5 * p * p * (3 - 2 * p));
    },
  };
}
