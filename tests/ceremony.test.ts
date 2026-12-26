import { describe, expect, it } from 'vitest';
import { ceremonyLength, MAX_BARS, stopTimes, timeline } from '../shared/ceremony.ts';

describe('Siegerehrung', () => {
  it('lässt die Balken von unten nach oben genau bei ihrer Punktzahl stehen', () => {
    const t = timeline([5000, 1200, 4980]);
    expect(t.stops.map((s) => s.score)).toEqual([1200, 4980, 5000]);
    for (const s of t.stops) expect(t.level(s.at)).toBe(s.score);
    expect(t.level(0)).toBe(0);
  });

  it('steigt nie zurück und hält vor der Entscheidung an', () => {
    const t = timeline([9000, 8990, 3000, 100, 0]);
    let before = 0;
    for (let ms = 0; ms < 20_000; ms += 16) {
      expect(t.level(ms)).toBeGreaterThanOrEqual(before);
      before = t.level(ms);
    }
    expect(t.stops[t.duel]!.score).toBe(8990);
    expect(t.level(t.silence)).toBe(8990);
  });

  it('dauert auf Handy und Leinwand gleich lang, egal wie es ausgeht', () => {
    const cases = [[700], [700, 700], [0, 0, 0], [900, 0], [900, 0, 0], [900, 900, 100], [5, 4, 3, 2, 1, 0]];
    for (const scores of cases) expect(timeline(scores).stops.at(-1)!.at, scores.join()).toBe(ceremonyLength(scores.length));
    const many = Array.from({ length: 50 }, (_, i) => i * 10);
    expect(timeline(many).stops).toHaveLength(MAX_BARS);
    expect(timeline(many).stops.at(-1)!.at).toBe(ceremonyLength(50));
    expect(ceremonyLength(50)).toBeLessThan(17_000);
  });

  it('lässt zwischen zwei Balken immer Zeit', () => {
    for (let n = 2; n <= MAX_BARS; n++) {
      const times = stopTimes(n);
      times.slice(1).forEach((at, i) => expect(at - times[i]!).toBeGreaterThanOrEqual(1400));
    }
  });
});
