import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { MAX_BARS, timeline } from '../../shared/ceremony.ts';
import type { HostPlayer } from '../../shared/types.ts';
import { Avatar } from '../common/Avatar.tsx';
import { reducedMotion } from '../common/motion.ts';
import { Confetti, formatNumber } from '../common/ui.tsx';
import { startCeremony } from './sounds.ts';

/** Alle Balken steigen gemeinsam. Bei seiner Punktzahl bleibt jeder stehen, zuletzt der erste Platz. */
export function Podium({ players, title, onDone }: { players: HostPlayer[]; title: string; onDone: () => void }) {
  const show = useMemo(() => timeline(players.slice(0, MAX_BARS).map((p) => p.score)), []);
  // Nach Kennung sortiert, damit die Reihenfolge nichts verrät.
  const bars = useMemo(() => players.slice(0, MAX_BARS).sort((a, b) => (a.id < b.id ? -1 : 1)), []);
  const chart = useRef<HTMLOListElement>(null);
  const [passed, setPassed] = useState(0);
  const [light, setLight] = useState(50);
  const done = passed >= show.stops.length;
  const stopped = (p: HostPlayer) => show.stops.findIndex((s) => s.score === p.score) < passed;
  const best = show.stops.at(-1)?.score || 1;

  useLayoutEffect(() => {
    const still = reducedMotion();
    const parts = [...chart.current!.children].map((li) => ({
      bar: li.querySelector<HTMLElement>('.bar')!,
      score: li.querySelector<HTMLElement>('.score')!,
    }));
    const start = performance.now();
    let count = 0;
    let frame = 0;
    const draw = () => {
      const t = performance.now() - start;
      const now = show.stops.filter((s) => t >= s.at).length;
      // Ohne Bewegung springt jeder Balken erst bei seinem Stopp auf die volle Höhe.
      const level = still ? (show.stops[now - 1]?.score ?? 0) : show.level(t);
      bars.forEach((p, i) => {
        const value = still && p.score > level ? 0 : Math.min(p.score, level);
        parts[i]!.bar.style.transform = `translateY(${100 - Math.max(1.5, (value / best) * 100)}%)`;
        parts[i]!.score.textContent = formatNumber(Math.round(value));
      });
      if (now > count) {
        count = now;
        setPassed(now);
        if (!still) {
          const force = now === show.stops.length ? 12 : 3 + now;
          chart.current!.animate(
            [0, 1, -0.7, 0.4, -0.2, 0].map((x) => ({ transform: `translateY(${x * force}px)` })),
            { duration: 380, easing: 'ease-out' },
          );
        }
      }
      if (now < show.stops.length) frame = requestAnimationFrame(draw);
    };
    draw();
    const silence = startCeremony(show);
    return () => {
      cancelAnimationFrame(frame);
      silence();
    };
  }, []);

  useEffect(() => {
    if (!done) return;
    const winner = chart.current!.querySelector('.win');
    if (winner) {
      const { left, width } = winner.getBoundingClientRect();
      setLight(((left + width / 2) / innerWidth) * 100);
    }
    const timer = setTimeout(onDone, 800);
    return () => clearTimeout(timer);
  }, [done]);

  const latest = bars.filter((p) => p.score === show.stops[passed - 1]?.score);
  return (
    <main className={`podium block b1 ${done ? 'done' : ''}`}>
      <div className="lights" style={{ '--x': `${light}%` } as CSSProperties} aria-hidden="true" />
      {done && <Confetti />}
      <h1>{title || 'Ergebnis'}</h1>
      <p className="sr" role="status">{latest.map((p) => `Platz ${p.rank}: ${p.name}, ${formatNumber(p.score)} Punkte`).join('. ')}</p>
      <ol className="bars" ref={chart} translate="no">
        {bars.map((p, i) => (
          <li key={p.id} className={`c${i % 6} ${stopped(p) ? 'stop' : ''} ${done && p.rank === 1 ? 'win' : ''}`}>
            <div className="tower">
              <div className="bar">
                <div className="crest">
                  <div className="face">
                    <Avatar value={p.avatar} />
                    {stopped(p) && <span className="medal num">{p.rank}</span>}
                  </div>
                  <span className="score num" />
                </div>
              </div>
            </div>
            <strong>{p.name}</strong>
          </li>
        ))}
      </ol>
      {done && players.length > MAX_BARS && (
        <ol className="rest" translate="no">
          {players.slice(MAX_BARS).map((p) => (
            <li key={p.id}><span className="num">{p.rank}</span><Avatar value={p.avatar} /><strong>{p.name}</strong><span className="num">{formatNumber(p.score)}</span></li>
          ))}
        </ol>
      )}
    </main>
  );
}
