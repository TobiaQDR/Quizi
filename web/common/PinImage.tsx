import { useState, type ComponentProps, type CSSProperties } from 'react';
import type { Area, Point } from '../../shared/types.ts';

/** Bild, dessen Rahmen genau so groß ist wie das Bild selbst. Nur dann stimmen Stellen in Prozent. */
export function PinImage({ src, children, ...rest }: { src: string } & ComponentProps<'div'>) {
  const [ratio, setRatio] = useState(16 / 9);
  return (
    <div className="pin-image" style={{ '--ratio': ratio } as CSSProperties} {...rest}>
      <img src={src} alt="Bild zur Frage" draggable={false} onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || 16 / 9)} />
      {children}
    </div>
  );
}

export const placed = ({ x, y }: Point): CSSProperties => ({ left: `${x * 100}%`, top: `${y * 100}%` });

export const Areas = ({ areas }: { areas: Area[] }) => (
  <svg className="areas" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
    {areas.map((a, i) =>
      'points' in a ? (
        <polygon key={i} points={a.points.map((p) => `${p.x},${p.y}`).join(' ')} />
      ) : (
        <ellipse key={i} cx={a.x + a.w / 2} cy={a.y + a.h / 2} rx={a.w / 2} ry={a.h / 2} />
      ),
    )}
  </svg>
);

/** Stelle eines Zeigers im Element als Anteil von Breite und Höhe */
export function pointIn(el: Element, e: { clientX: number; clientY: number }): Point {
  const box = el.getBoundingClientRect();
  const within = (v: number) => Math.min(1, Math.max(0, v));
  return { x: within((e.clientX - box.left) / box.width), y: within((e.clientY - box.top) / box.height) };
}
