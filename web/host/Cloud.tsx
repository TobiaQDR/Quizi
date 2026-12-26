import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { Reveal } from '../../shared/types.ts';

interface Box { x: number; y: number; w: number; h: number }
const GAP_X = 16;
const GAP_Y = 5;
const RING = 5;
const MAX_FONT = 170;

/** Sucht für jedes Wort den freien Platz, der der Mitte am nächsten liegt. Häufige Wörter kommen zuerst. */
function pack(sizes: { w: number; h: number }[], ratio: number): Box[] {
  const done: Box[] = [];
  sizes.forEach(({ w, h }, n) => {
    for (let r = 0; ; r += RING) {
      const steps = Math.max(1, Math.ceil((2 * Math.PI * r) / 14));
      for (let s = 0; s < steps; s++) {
        // Jedes Wort sucht ab einem anderen Winkel, damit die Wolke rundum wächst.
        const angle = n * 2.4 + (s / steps) * 2 * Math.PI;
        const box = { x: Math.cos(angle) * r * ratio - w / 2, y: Math.sin(angle) * r - h / 2, w, h };
        if (done.some((o) => box.x < o.x + o.w + GAP_X && o.x < box.x + w + GAP_X && box.y < o.y + o.h + GAP_Y && o.y < box.y + h + GAP_Y)) continue;
        done.push(box);
        return;
      }
    }
  });
  return done;
}

export function Cloud({ words }: { words: NonNullable<Reveal['words']> }) {
  const frame = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useLayoutEffect(() => {
    const outer = frame.current;
    const inner = list.current;
    if (!outer || !inner) return;
    const layout = () => {
      const { clientWidth: width, clientHeight: height } = outer;
      if (!width || !height) return;
      const items = [...inner.children] as HTMLElement[];
      const boxes = pack(items.map((el) => ({ w: el.offsetWidth, h: el.offsetHeight })), Math.min(3, Math.max(0.6, width / height)));
      const left = Math.min(...boxes.map((b) => b.x));
      const top = Math.min(...boxes.map((b) => b.y));
      const w = Math.max(...boxes.map((b) => b.x + b.w)) - left;
      const h = Math.max(...boxes.map((b) => b.y + b.h)) - top;
      const largest = parseFloat(getComputedStyle(items[0]!).fontSize);
      const scale = Math.min((width * 0.96) / w, (height * 0.96) / h, MAX_FONT / largest);
      items.forEach((el, i) => Object.assign(el.style, { left: `${boxes[i]!.x - left}px`, top: `${boxes[i]!.y - top}px` }));
      Object.assign(inner.style, { width: `${w}px`, height: `${h}px`, transform: `translate(-50%, -50%) scale(${scale})` });
    };
    layout();
    const observer = new ResizeObserver(layout);
    observer.observe(outer);
    return () => observer.disconnect();
  }, [words]);

  if (words.length === 0) return <p className="cloud none">Keine Antworten</p>;
  const most = words[0]!.count;
  return (
    <div ref={frame} className="cloud">
      <ul ref={list} aria-label="Wortwolke" translate="no">
        {words.map((w, i) => (
          <li
            key={w.text}
            className={most === 1 ? '' : w.count === most ? 'most' : w.count === 1 ? 'rare' : ''}
            style={{ '--weight': most > 1 ? (w.count - 1) / (most - 1) : 0, animationDelay: `${Math.min(i * 35, 900)}ms` } as CSSProperties}
          >
            {w.text}{w.count > 1 && <span className="sr"> {w.count}-mal</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
