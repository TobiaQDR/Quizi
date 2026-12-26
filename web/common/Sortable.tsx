import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { enter, glide } from './motion.ts';

const START_AFTER_PX = 5;
const SCROLL_EDGE_PX = 50;

export interface DragHandle {
  /** Für das Element, an dem gezogen wird. */
  pointer: { onPointerDown: (e: PointerEvent) => void; style: CSSProperties };
  /** Für den Griff: Pfeiltasten verschieben ohne Maus. */
  grip: { tabIndex: number; role: string; 'data-grip': true; 'aria-label': string; onKeyDown: (e: KeyboardEvent) => void };
}

interface Props<T> {
  items: T[];
  itemKey: (item: T, index: number) => string | number;
  itemLabel: (item: T, index: number) => string;
  itemClass?: (item: T, index: number) => string;
  className?: string;
  disabled?: boolean;
  /** Gleich große Kacheln in mehreren Spalten */
  grid?: boolean;
  onMove: (from: number, to: number) => void;
  children: (item: T, index: number, handle: DragHandle) => ReactNode;
}

export function moved<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** Liste oder Raster zum Umsortieren per Maus, Finger oder Pfeiltasten. */
export function Sortable<T>({ items, itemKey, itemLabel, itemClass, className, disabled, grid, onMove, children }: Props<T>) {
  const list = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number; x: number; offset: number; shift: number; rects: DOMRect[] }>();
  const stop = useRef<() => void>(undefined);
  const move = useRef(onMove);
  move.current = onMove;
  /** Wo die Zeilen beim Loslassen zu sehen waren, in der neuen Reihenfolge. */
  const settle = useRef<DOMRect[]>(undefined);
  const known = useRef<Set<Element>>(undefined);
  const release = (from: number, to: number) => {
    settle.current = moved([...list.current!.children].map((row) => row.getBoundingClientRect()), from, to);
  };
  useLayoutEffect(() => {
    const rows = [...list.current!.children];
    const old = settle.current;
    settle.current = undefined;
    if (old) {
      rows.forEach((row, i) => {
        const now = row.getBoundingClientRect();
        if (old[i]) glide(row, old[i].left - now.left, old[i].top - now.top);
      });
    } else if (known.current) rows.filter((row) => !known.current!.has(row)).forEach(enter);
    known.current = new Set(rows);
  });

  useEffect(() => () => stop.current?.(), []);

  const start = (from: number, e: PointerEvent) => {
    if (disabled || e.button !== 0 || items.length < 2) return;
    stop.current?.();
    const { pointerId } = e;
    for (const row of list.current!.children) row.getAnimations().forEach((a) => a.finish());
    const startY = e.clientY;
    const startX = e.clientX;
    const rects = [...list.current!.children].map((row) => row.getBoundingClientRect());
    const own = rects[from]!;
    const shift = own.height + (rects[1]!.top - rects[0]!.bottom);
    const scroller = scrollParent(list.current!);
    const startScroll = scroller?.scrollTop ?? 0;
    let y = startY;
    let x = startX;
    let to = from;
    let active = false;
    let frame = 0;

    const update = () => {
      const offset = y - startY + (scroller?.scrollTop ?? 0) - startScroll;
      to = from;
      if (grid) {
        const distance = (r: DOMRect) => Math.hypot(r.left - own.left - (x - startX), r.top - own.top - offset);
        rects.forEach((r, i) => {
          if (distance(r) < distance(rects[to]!)) to = i;
        });
      } else rects.forEach((r, i) => {
        const middle = r.top + r.height / 2;
        if (i > from && own.bottom + offset > middle) to = Math.max(to, i);
        if (i < from && own.top + offset < middle) to = Math.min(to, i);
      });
      setDrag({ from, to, x: grid ? x - startX : 0, offset, shift, rects });
    };
    const autoScroll = () => {
      if (scroller) {
        const box = scroller.getBoundingClientRect();
        const before = scroller.scrollTop;
        if (y < box.top + SCROLL_EDGE_PX) scroller.scrollTop -= 8;
        else if (y > box.bottom - SCROLL_EDGE_PX) scroller.scrollTop += 8;
        if (scroller.scrollTop !== before) update();
      }
      frame = requestAnimationFrame(autoScroll);
    };
    const onPointerMove = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      y = ev.clientY;
      x = ev.clientX;
      if (!active) {
        if (Math.hypot(x - startX, y - startY) < START_AFTER_PX) return;
        active = true;
        frame = requestAnimationFrame(autoScroll);
      }
      ev.preventDefault();
      update();
    };
    const finish = (ev?: globalThis.PointerEvent) => {
      if (ev && ev.pointerId !== pointerId) return;
      cancelAnimationFrame(frame);
      removeEventListener('pointermove', onPointerMove);
      removeEventListener('pointerup', finish);
      removeEventListener('pointercancel', cancel);
      removeEventListener('keydown', onEscape);
      stop.current = undefined;
      if (!active) return;
      const drop = ev?.type === 'pointerup' && to !== from;
      release(from, drop ? to : from);
      setDrag(undefined);
      if (ev?.type !== 'pointerup') return;
      // Das Loslassen soll nicht zusätzlich als Klick zählen.
      const swallow = (c: MouseEvent) => {
        c.stopPropagation();
        c.preventDefault();
      };
      addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => removeEventListener('click', swallow, { capture: true }));
      if (drop) move.current(from, to);
    };
    const cancel = (ev: globalThis.PointerEvent) => finish(ev);
    const onEscape = (ev: globalThis.KeyboardEvent) => ev.key === 'Escape' && finish();
    addEventListener('pointermove', onPointerMove, { passive: false });
    addEventListener('pointerup', finish);
    addEventListener('pointercancel', cancel);
    addEventListener('keydown', onEscape);
    stop.current = () => finish();
  };

  const onKeyDown = (index: number, e: KeyboardEvent) => {
    const to = index + (/^Arrow(Up|Left)$/.test(e.key) ? -1 : /^Arrow(Down|Right)$/.test(e.key) ? 1 : 0);
    if (to === index || disabled) return;
    e.preventDefault();
    if (to < 0 || to >= items.length) return;
    release(index, to);
    onMove(index, to);
    requestAnimationFrame(() => list.current?.children[to]?.querySelector<HTMLElement>('[data-grip]')?.focus());
  };

  const styleOf = (i: number): CSSProperties | undefined => {
    if (!drag) return undefined;
    if (i === drag.from) return { transform: `translate(${drag.x}px, ${drag.offset}px)`, position: 'relative', zIndex: 2 };
    if (grid) {
      const at = i > drag.from && i <= drag.to ? i - 1 : i < drag.from && i >= drag.to ? i + 1 : i;
      const [a, b] = [drag.rects[i]!, drag.rects[at]!];
      return { transform: `translate(${b.left - a.left}px, ${b.top - a.top}px)`, transition: 'transform 320ms var(--glide)' };
    }
    const by = i > drag.from && i <= drag.to ? -drag.shift : i < drag.from && i >= drag.to ? drag.shift : 0;
    return { transform: `translateY(${by}px)`, transition: 'transform 320ms var(--glide)' };
  };

  return (
    <ol ref={list} className={`sortable ${className ?? ''}`}>
      {items.map((item, i) => (
        <li key={itemKey(item, i)} className={`${itemClass?.(item, i) ?? ''} ${drag?.from === i ? 'dragging' : ''}`} style={styleOf(i)}>
          {children(item, i, {
            pointer: { onPointerDown: (e) => start(i, e), style: { touchAction: 'none', cursor: drag ? 'grabbing' : 'grab' } },
            grip: {
              tabIndex: disabled ? -1 : 0,
              role: 'button',
              'data-grip': true,
              'aria-label': `${itemLabel(item, i)} verschieben, Platz ${i + 1} von ${items.length}. Pfeiltasten benutzen.`,
              onKeyDown: (e) => onKeyDown(i, e),
            },
          })}
        </li>
      ))}
    </ol>
  );
}

function scrollParent(el: HTMLElement): HTMLElement | undefined {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) return p;
  }
  return undefined;
}

export const GripIcon = () => (
  <svg className="grip-icon" viewBox="0 0 16 24" aria-hidden="true">
    {[5, 12, 19].flatMap((y) => [4, 12].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="2" />))}
  </svg>
);
