import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { flushSync } from 'react-dom';

// Eine Bewegungssprache für alles. Dieselben Werte stehen in base.css als --glide und --spring.
export const GLIDE = 'cubic-bezier(0.32, 0.72, 0, 1)';
export const SPRING = CSS.supports('transition-timing-function', 'linear(0, 1)')
  ? 'linear(0, 0.064, 0.209, 0.383, 0.554, 0.703, 0.822, 0.911, 0.971, 1.009, 1.029, 1.038, 1.038, 1.034, 1.027, 1.02, 1.014, 1.009, 1.005, 1.002, 1, 0.999 75%, 1)'
  : 'cubic-bezier(0.3, 1.3, 0.5, 1)';

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let jobs: (() => void)[] = [];
let waiting = false;
let running: ViewTransition | undefined;

/**
 * Führt eine Zustandsänderung als weichen Übergang aus. Änderungen, die währenddessen eintreffen,
 * laufen in derselben Reihenfolge mit, damit nie ein älterer Stand einen neueren überschreibt.
 */
export function smoothly(update: () => void, animate = true, direction: 'forward' | 'back' | 'next' | 'previous' | 'none' = 'none') {
  jobs.push(update);
  if (waiting) return;
  const run = () => {
    waiting = false;
    const list = jobs;
    jobs = [];
    flushSync(() => list.forEach((job) => job()));
  };
  if (!animate || document.hidden || !document.startViewTransition || reducedMotion()) return run();
  waiting = true;
  document.documentElement.dataset.direction = direction;
  const transition = document.startViewTransition(run);
  running = transition;
  // Wird ein Übergang vom nächsten abgelöst, ist das kein Fehler.
  transition.ready.catch(() => {});
  transition.finished.catch(() => {});
}

/** Ein laufender Übergang fängt Berührungen ab. Wo jede Zehntelsekunde zählt, endet er sofort. */
export const stopTransition = () => running?.skipTransition();

/** Das direkte Kind wächst beim Erscheinen sanft herein. */
export function enter(el: Element) {
  if (!reducedMotion()) el.animate([{ opacity: 0, scale: 0.8 }, { opacity: 1, scale: 1 }], { duration: 450, easing: SPRING });
}

export function glide(el: Element, x: number, y: number) {
  if ((Math.abs(x) < 1 && Math.abs(y) < 1) || reducedMotion()) return;
  el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: 450, easing: SPRING });
}

/** Kommt etwas dazu oder fällt weg, gleiten die übrigen Kinder an ihren neuen Platz. */
export function useGlidingList(list: RefObject<HTMLElement | null>, signature: string) {
  const places = useRef(new Map<Element, [number, number]>());
  const first = useRef(true);
  const measure = () => {
    places.current = new Map([...(list.current?.children ?? [])].map((el) => [el, [(el as HTMLElement).offsetLeft, (el as HTMLElement).offsetTop]]));
  };
  useLayoutEffect(() => {
    const before = places.current;
    measure();
    for (const [el, [x, y]] of places.current) {
      const old = before.get(el);
      if (old) glide(el, old[0] - x, old[1] - y);
      else if (!first.current) enter(el);
    }
    first.current = false;
  }, [signature]);
  useEffect(() => {
    // Ändert sich nur die Fenstergröße, soll später nichts quer durchs Bild fliegen.
    const observer = new ResizeObserver(measure);
    if (list.current) observer.observe(list.current);
    return () => observer.disconnect();
  }, []);
}
