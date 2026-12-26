import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import type { Area, Point } from '../../shared/types.ts';
import { Areas, PinImage, placed, pointIn } from '../common/PinImage.tsx';

type Oval = Extract<Area, { w: number }>;
const MIN = 0.03;
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
const between = (a: Point, b: Point): Oval => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

/** Aufziehen markiert den richtigen Bereich neu, Ziehen am Bereich verschiebt ihn, an der Ecke ändert sich die Größe. */
export function PinEditor({ src, areas, onChange }: { src: string; areas: Area[]; onChange: (areas: Area[]) => void }) {
  const drag = useRef<(at: Point) => Oval>(undefined);
  const oval = areas.length === 1 && !('points' in areas[0]!) ? areas[0] : undefined;
  const box = (e: PointerEvent) => (e.currentTarget as Element).closest('.pin-image')!;

  const start = (e: PointerEvent, make: (from: Point) => (at: Point) => Oval) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    box(e).setPointerCapture(e.pointerId);
    drag.current = make(pointIn(box(e), e));
  };
  const resize = (o: Oval) => () => (at: Point): Oval => ({ ...o, w: clamp(at.x - o.x, MIN, 1 - o.x), h: clamp(at.y - o.y, MIN, 1 - o.y) });
  const shift = (o: Oval, dx: number, dy: number): Oval => ({ ...o, x: clamp(o.x + dx, 0, 1 - o.w), y: clamp(o.y + dy, 0, 1 - o.h) });
  const keys = (e: KeyboardEvent) => {
    const [dx, dy] = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] }[e.key] ?? [];
    if (dx === undefined || dy === undefined) return;
    e.preventDefault();
    if (!oval) return onChange([{ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }]);
    onChange([e.shiftKey ? { ...oval, w: clamp(oval.w + dx, MIN, 1 - oval.x), h: clamp(oval.h + dy, MIN, 1 - oval.y) } : shift(oval, dx, dy)]);
  };

  return (
    <PinImage
      src={src}
      tabIndex={0}
      role="application"
      aria-label="Richtiger Bereich. Pfeiltasten verschieben, mit Umschalttaste ändern sie die Größe."
      onKeyDown={keys}
      onPointerDown={(e) => start(e, (from) => (at) => between(from, at))}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const next = drag.current(pointIn(e.currentTarget, e));
        // Ein bloßer Klick soll einen markierten Bereich nicht löschen.
        if (next.w >= 0.01 && next.h >= 0.01) onChange([next]);
      }}
      onPointerUp={() => (drag.current = undefined)}
      onPointerCancel={() => (drag.current = undefined)}
    >
      <Areas areas={areas} />
      {areas.length === 0 && <p className="pin-hint">Richtigen Bereich aufziehen</p>}
      {oval && (
        <div
          className="oval"
          style={{ ...placed(oval), width: `${oval.w * 100}%`, height: `${oval.h * 100}%` }}
          onPointerDown={(e) => start(e, (from) => (at) => shift(oval, at.x - from.x, at.y - from.y))}
        >
          <i onPointerDown={(e) => start(e, resize(oval))} />
        </div>
      )}
    </PinImage>
  );
}
