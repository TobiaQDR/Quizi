import { useEffect, useRef, useState } from 'react';
import { reducedMotion } from './motion.ts';
import type { MediaView } from '../../shared/types.ts';
import { Youtube } from './Youtube.tsx';

const SHAPES = [
  <circle key="0" cx="12" cy="12" r="10" />,
  <rect key="1" x="3" y="3" width="18" height="18" rx="2" />,
  <path key="2" d="M12 2 23 21H1Z" />,
  <path key="3" d="m12 1 3.2 7.3 7.8.8-5.9 5.3 1.7 7.8L12 18.1l-6.8 4.1 1.7-7.8L1 9.1l7.8-.8Z" />,
  <path key="4" d="M6.5 2.5h11L23 12l-5.5 9.5h-11L1 12Z" />,
  <path key="5" d="M8.5 2h7v6.5H22v7h-6.5V22h-7v-6.5H2v-7h6.5Z" />,
];
export const SHAPE_NAMES = ['Kreis', 'Quadrat', 'Dreieck', 'Stern', 'Sechseck', 'Kreuz'];

export function Shape({ index }: { index: number }) {
  return (
    <svg className="shape" viewBox="0 0 24 24" aria-hidden="true">
      {SHAPES[index % SHAPES.length]}
    </svg>
  );
}

const ICONS = {
  plus: 'M12 5v14M5 12h14',
  back: 'M15 18l-6-6 6-6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  edit: 'M4 20h4L19.500 8.500l-4-4L4 16zM13 7l4 4',
  camera: 'M3.500 8H7.500L9 5.500h6L16.500 8h4v11h-17zM15.500 13.200a3.500 3.500 0 11-7 0 3.500 3.500 0 017 0z',
  close: 'M6 6l12 12M18 6L6 18',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  play: 'M8 5.5v13l10.5-6.5z',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01',
  video: 'M3 7h12v10H3zM15 10.5l6-3v9l-6-3',
  audio: 'M9 17V6l10-2v11M9 17a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0zM19 15a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z',
  youtube: 'M3 6h18v12H3zM10.5 9.5v5l4-2.5z',
  trash: 'M5 7h14M10 11v6M14 11v6M7 7l1 13h8l1-13M9 7V4h6v3',
  copy: 'M9 9h11v11H9zM5 15V4h11',
  sound: 'M4 9.5v5h4l5 4v-13l-5 4zM16.5 9a4.5 4.5 0 010 6M19 6.5a8 8 0 010 11',
  mute: 'M4 9.5v5h4l5 4v-13l-5 4zM17 9.5l5 5M22 9.5l-5 5',
  fullscreen: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM19 14h.01M15 19h.01',
  search: 'M17.500 10.500a7 7 0 11-14 0 7 7 0 0114 0zM15.500 15.500L21 21',
  gif: 'M3 6h18v12H3zM9.500 10H8a2 2 0 000 4h1.500v-2M13 10v4M16.500 14v-4H19M16.500 12h2',
  settings: 'M4 7h9M18 7h2M4 17h2M11 17h9M18 7a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0zM11 17a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0z',
  skip: 'M6 5.5v13l9-6.5zM18.5 5.5v13',
  lock: 'M5 11h14v9H5zM8 11V8a4 4 0 018 0v3',
  unlock: 'M5 11h14v9H5zM8 11V7a4 4 0 017.6-1.7',
  folder: 'M3 6h6l2 2.5h10V19H3z',
  download: 'M12 4v11M7 10.5l5 5 5-5M5 20h14',
  upload: 'M12 16V5M7 9.5l5-5 5 5M5 20h14',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM15 12a3 3 0 11-6 0 3 3 0 016 0z',
  wifi: 'M2.5 9a14.5 14.5 0 0119 0M6 12.8a9.5 9.5 0 0112 0M9.2 16.4a4.5 4.5 0 015.6 0M12 20h.01',
  globe: 'M21 12a9 9 0 11-18 0 9 9 0 0118 0zM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18',
  refresh: 'M20 11.5a8 8 0 10-2.3 6M20 5v6.5h-6.5',
  exit: 'M14 4h5v16h-5M9.5 8l-4 4 4 4M6 12h9',
  users: 'M12.5 8a3.5 3.5 0 11-7 0 3.5 3.5 0 017 0zM2.5 20c.4-4 2.8-6 6.5-6s6.1 2 6.5 6M16 4.9a3.5 3.5 0 010 6.2M18 14.5c2 .8 3.200 2.600 3.500 5.500',
  quiz: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  multi: 'M3 6.500l2 2 3.500-4M3 16.500l2 2 3.500-4M12.500 7H21M12.500 17H21',
  truefalse: 'M3 12.500l3 3 5-6.500M15 9l6 6M21 9l-6 6',
  text: 'M3 7h18v10H3zM6.500 10.500h.01M10 10.500h.01M13.500 10.500h.01M17 10.500h.01M8 14h8',
  pin: 'M12 21.500S5.500 15 5.500 9.500a6.500 6.500 0 0113 0c0 5.500-6.500 12-6.500 12zM14.500 9.500a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0z',
  poll: 'M4 20V11h4v9zM10 20V4h4v16zM16 20v-6h4v6z',
  cloud: 'M7 18.500a4.500 4.500 0 01-.6-8.960 6 6 0 0111.500-1.040A5 5 0 0117.500 18.500zM8.500 14.500h.01M12 14.500h.01M15.500 14.500h.01',
  slide: 'M3 4h18v12H3zM12 16v4M8 20h8M7 8.500h10M7 12h6',
  puzzle: 'M4 6h9M4 12h9M4 18h9M18.500 5v14M15.500 16l3 3 3-3',
  slider: 'M3 12h7M16 12h5M16 12a3 3 0 11-6 0 3 3 0 016 0z',
};
export type IconName = keyof typeof ICONS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className={`icon ${name === 'play' ? 'solid' : name === 'more' ? 'dots' : ''}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

export function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: 28 }, (_, i) => (
        <span key={i} className={`c${i % 6}`} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i * 173) % 1400}ms`, animationDuration: `${2400 + ((i * 97) % 900)}ms` }}>
          <Shape index={i % 6} />
        </span>
      ))}
    </div>
  );
}

export const formatNumber = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 6 });

/** Sekunden mit fester Zahl von Nachkommastellen, damit beim Zählen nichts springt. */
export const formatSeconds = (seconds: number, digits = 1) =>
  `${seconds.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })}\u00a0s`;

/** Punktzahl, die vom vorherigen Wert hochzählt. */
export function Count({ value, from, digits = 0, format = formatNumber }: { value: number; from?: number; digits?: number; format?: (n: number) => string }) {
  const box = useRef<HTMLSpanElement>(null);
  const shown = useRef(from ?? value);
  useEffect(() => {
    const start = shown.current;
    const began = performance.now();
    let frame = 0;
    const step = () => {
      const t = reducedMotion() ? 1 : Math.min(1, (performance.now() - began) / 900);
      shown.current = Number((start + (value - start) * (1 - (1 - t) ** 4)).toFixed(digits));
      box.current!.textContent = format(shown.current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <span ref={box} />;
}

/** Zählt vom Eintreffen des Zustands herunter. `stamp` ändert sich mit jedem neuen Zustand. */
export function useRemaining(remainingMs: number | undefined, stamp: unknown): number | undefined {
  const [, tick] = useState(0);
  const start = useRef({ stamp, at: performance.now() });
  if (start.current.stamp !== stamp) start.current = { stamp, at: performance.now() };
  const active = remainingMs !== undefined;
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => tick((n) => n + 1), 100);
    return () => clearInterval(timer);
  }, [active, stamp]);
  if (remainingMs === undefined) return undefined;
  return Math.max(0, remainingMs - (performance.now() - start.current.at));
}

/** Der Browser animiert den Balken selbst, deshalb läuft er flüssig statt in Schritten. */
export function TimeBar({ remaining, duration }: { remaining?: number; duration?: number }) {
  const bar = useRef<HTMLDivElement>(null);
  const animation = useRef<Animation>(undefined);
  useEffect(() => {
    if (remaining === undefined || !duration) {
      animation.current?.cancel();
      animation.current = undefined;
      return;
    }
    const passed = duration - remaining;
    const a = animation.current;
    // Nur neu ansetzen, wenn der Balken spürbar von der echten Zeit abweicht.
    if (a && a.effect!.getTiming().duration === duration && Math.abs(Number(a.currentTime) - passed) < 150) return;
    a?.cancel();
    const next = bar.current!.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration, fill: 'forwards' });
    next.currentTime = passed;
    animation.current = next;
  });
  useEffect(() => () => {
    animation.current?.cancel();
    animation.current = undefined;
  }, []);
  return (
    <div className="timebar" aria-hidden="true">
      <div ref={bar} style={{ transform: 'scaleX(0)' }} />
    </div>
  );
}

/** onEnd meldet, wann Video oder Audio zu Ende ist. */
export function MediaBox({ media, audio, play, onEnd }: { media?: MediaView; audio?: string; play: boolean; onEnd?: () => void }) {
  if (!media && !audio) return null;
  return (
    <div className="media">
      {media?.kind === 'image' && <img src={media.url} alt="Bild zur Frage" />}
      {media?.kind === 'video' && <video src={media.url} controls autoPlay={play} playsInline onEnded={onEnd} />}
      {media?.kind === 'youtube' && <Youtube key={`${media.videoId} ${media.start} ${media.end}`} video={media} play={play} onEnd={onEnd} />}
      {audio && <audio src={audio} controls autoPlay={play} onEnded={!media || media.kind === 'image' ? onEnd : undefined} />}
    </div>
  );
}
