import { useEffect, useRef, useState } from 'react';
import type { MediaView } from '../../shared/types.ts';
import { Icon } from './ui.tsx';

type Video = Extract<MediaView, { kind: 'youtube' }>;

const ORIGIN = 'https://www.youtube-nocookie.com';
const ENDED = 0;
const PLAYING = 1;
const PAUSED = 2;
const CUED = 5;
/** Meldet sich der Player bis dahin nicht, bleibt das Video lieber sichtbar als für immer verdeckt. */
const SILENT_MS = 6000;

function address(m: Video, play: boolean) {
  const p = new URLSearchParams({ rel: '0', playsinline: '1', controls: '0', disablekb: '1', fs: '0', iv_load_policy: '3', enablejsapi: '1', origin: location.origin });
  if (play) p.set('autoplay', '1');
  if (m.start) p.set('start', String(Math.floor(m.start)));
  if (m.end) p.set('end', String(Math.ceil(m.end)));
  return `${ORIGIN}/embed/${m.videoId}?${p}`;
}

/**
 * YouTube-Video, dessen Titel nichts verrät. Einen Schalter dafür gibt es bei YouTube nicht mehr. Deshalb ist der
 * Player höher als sein Ausschnitt, die Titelzeile liegt außerhalb (siehe .youtube in base.css). Steht das Video,
 * liegt eine Abdeckung darüber, die Tipps durchlässt: Der Player selbst startet und hält dann an.
 */
export function Youtube({ video, play, onEnd }: { video: Video; play: boolean; onEnd?: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [covered, setCovered] = useState(true);
  const [blocked, setBlocked] = useState(false);
  const ended = useRef(onEnd);
  ended.current = onEnd;

  useEffect(() => {
    const player = frame.current!;
    let heard = false;
    let started = false;
    const send = (message: object) => player.contentWindow?.postMessage(JSON.stringify({ id: 1, channel: 'widget', ...message }), ORIGIN);
    const hello = setInterval(() => send({ event: 'listening' }), 250);
    const silent = setTimeout(() => {
      if (heard) return;
      clearInterval(hello);
      setCovered(false);
    }, SILENT_MS);
    const listen = (e: MessageEvent) => {
      if (e.source !== player.contentWindow || e.origin !== ORIGIN || typeof e.data !== 'string') return;
      let data: { event?: string; info?: unknown };
      try {
        data = JSON.parse(e.data);
      } catch {
        return;
      }
      if (!heard) {
        heard = true;
        clearInterval(hello);
        for (const name of ['onStateChange', 'onError']) send({ event: 'command', func: 'addEventListener', args: [name] });
      }
      // Die Meldung von YouTube läge außerhalb des Ausschnitts und nennt oft den Titel.
      if (data.event === 'onError') return setBlocked(true);
      const state = data.event === 'onStateChange' ? data.info : (data.info as { playerState?: number } | null)?.playerState;
      if (state === PLAYING) {
        started = true;
        setCovered(false);
      } else if (state === PAUSED || state === CUED) setCovered(true);
      else if (state === ENDED) {
        setCovered(true);
        if (started) ended.current?.();
        started = false;
      }
    };
    addEventListener('message', listen);
    return () => {
      clearInterval(hello);
      clearTimeout(silent);
      removeEventListener('message', listen);
    };
  }, []);

  return (
    <div className={`youtube ${covered || blocked ? 'covered' : ''}`}>
      <iframe ref={frame} title="Video zur Frage" src={address(video, play)} allow="autoplay; encrypted-media" referrerPolicy="strict-origin-when-cross-origin" />
      {blocked ? <p className="cover" role="alert">YouTube erlaubt dieses Video hier nicht</p> : <div className="cover" aria-hidden="true"><span><Icon name="play" /></span></div>}
    </div>
  );
}
