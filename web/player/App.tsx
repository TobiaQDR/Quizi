import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Logo } from '../common/Logo.tsx';
import { io, type Socket } from 'socket.io-client';
import { randomAvatar } from '../../shared/avatars.ts';
import { ceremonyLength } from '../../shared/ceremony.ts';
import { type AnswerValue, type JoinReply, type PlayerState, type PlayerStats, type PlayerToServer, type ServerToPlayer } from '../../shared/types.ts';
import { smoothly, stopTransition } from '../common/motion.ts';
import { Confetti, Count, formatNumber, formatSeconds, MediaBox, TimeBar, useRemaining, Icon, type IconName } from '../common/ui.tsx';
import { Avatar } from '../common/Avatar.tsx';
import { Answers } from './Answers.tsx';
import { AvatarPicker } from './AvatarPicker.tsx';

/** Auf dem Handy würde sonst sofort die Tastatur aufspringen. */
const desktop = matchMedia('(pointer: fine)').matches;
const STORE = 'quizi-player';
interface Saved { pin: string; token: string; name: string }

function load(): Saved | undefined {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? 'null') ?? undefined;
  } catch {
    return undefined;
  }
}
function store(saved?: Saved) {
  try {
    if (saved) localStorage.setItem(STORE, JSON.stringify(saved));
    else localStorage.removeItem(STORE);
  } catch {
    /* privater Modus: Rückkehr nach Neuladen geht dann nicht */
  }
}

const urlPin = new URLSearchParams(location.search).get('pin') ?? '';
const socket: Socket<ServerToPlayer, PlayerToServer> = io({ reconnectionDelayMax: 3000 });

/** Bild, das vor dem Beitritt gewählt wurde. Ein eigenes Bild bleibt nur hier im Speicher der Seite. */
interface Choice { avatar: string; picture?: Blob }

async function upload(token: string, picture: Blob) {
  const res = await fetch('/avatar', { method: 'POST', headers: { 'Content-Type': 'image/jpeg', 'X-Player': token }, body: picture }).catch(() => undefined);
  if (!res?.ok) throw new Error('Das hat nicht geklappt. Versuch es noch mal.');
}

export function App() {
  const choice = useRef<Choice>({ avatar: randomAvatar() });
  const [chosen, setChosen] = useState(choice.current.avatar);
  const saved = useRef<Saved | undefined>(load());
  const [state, setState] = useState<PlayerState>();
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const [ended, setEnded] = useState(false);
  const [busy, setBusy] = useState(false);

  const join = useCallback((data: { pin: string; name?: string; token?: string }, quiet = false) => {
    setBusy(true);
    const { avatar, picture } = choice.current;
    socket.emit('join', { ...data, avatar: picture ? undefined : avatar }, (r: JoinReply) => {
      setBusy(false);
      if (r.ok) {
        // Klappt das nicht, bleibt ein zufälliges Bild, das sich in der Lobby ändern lässt.
        if (picture && !data.token) upload(r.token, picture).catch(() => {});
        saved.current = { pin: data.pin, token: r.token, name: data.name ?? saved.current?.name ?? '' };
        store(saved.current);
        setError('');
        setEnded(false);
      } else {
        if (data.token) {
          saved.current = undefined;
          store();
          setState(undefined);
        }
        if (!quiet) setError(r.error);
      }
    });
  }, []);

  const pickAvatar = async (next: string | Blob) => {
    if (state && typeof next === 'string') {
      const ok = await socket.timeout(5000).emitWithAck('avatar', next).catch(() => false);
      if (!ok) throw new Error('Das hat nicht geklappt. Versuch es noch mal.');
    } else if (state && saved.current) await upload(saved.current.token, next as Blob);
    if (choice.current.picture) URL.revokeObjectURL(choice.current.avatar);
    choice.current = typeof next === 'string' ? { avatar: next } : { avatar: URL.createObjectURL(next), picture: next };
    setChosen(choice.current.avatar);
  };

  useEffect(() => {
    const onConnect = () => {
      setConnected(true);
      const s = saved.current;
      if (s && (!urlPin || urlPin === s.pin)) join({ pin: s.pin, token: s.token }, true);
    };
    const onDisconnect = () => setConnected(false);
    const onGone = (reason: 'kicked' | 'ended') => {
      saved.current = undefined;
      store();
      if (reason === 'kicked') {
        setState(undefined);
        setError('Du wurdest entfernt.');
        setTimeout(() => socket.connect(), 500);
      } else smoothly(() => setEnded(true));
    };
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    let screen = '';
    socket.on('state', (s) => {
      const next = `${s.phase === 'leaderboard' ? 'reveal' : s.phase} ${s.questionIndex}`;
      const changed = next !== screen;
      screen = next;
      // Antwortflächen müssen sofort antippbar sein, sie bewegen sich nur per CSS herein.
      const answering = s.phase === 'answering' && !s.answered;
      smoothly(() => setState(s), changed && !answering);
      if (changed && answering) stopTransition();
    });
    socket.on('gone', onGone);
    socket.on('rtt', (reply) => reply());
    if (socket.connected) onConnect();
    return () => void socket.removeAllListeners();
  }, [join]);

  // Bildschirm anlassen, solange gespielt wird.
  const playing = !!state && !ended;
  useEffect(() => {
    if (!playing || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    const request = () => {
      if (document.visibilityState === 'visible') navigator.wakeLock.request('screen').then((l) => (lock = l), () => {});
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      document.removeEventListener('visibilitychange', request);
      void lock?.release();
    };
  }, [playing]);

  usePreload(state);

  // Der eigene Platz erscheint erst, wenn das Podest auf dem großen Bildschirm fertig ist.
  const [revealed, setRevealed] = useState(false);
  const podium = state?.phase === 'podium';
  useEffect(() => {
    if (!podium) return setRevealed(false);
    const timer = setTimeout(() => smoothly(() => setRevealed(true)), ceremonyLength(state.playerCount) + 600);
    return () => clearTimeout(timer);
  }, [podium]);
  const final = revealed || ended;

  const again = () =>
    smoothly(() => {
      setState(undefined);
      setEnded(false);
    });
  return (
    <>
      {/* Bleibt immer stehen, denn nur dann lesen Screenreader jede Änderung vor. */}
      <p className="sr" role="status">{state && announcement(state, ended, final)}</p>
      {!connected && <div className="offline" role="status"><span className="spinner" />Verbinde…</div>}
      {!state ? (
        <Join error={error} busy={busy || !connected} picker={<AvatarPicker value={chosen} onPick={pickAvatar} />} onJoin={(pin, name) => join({ pin, name })} />
      ) : (
        <>
          <header className="bar">
            <Avatar value={state.avatar} />
            <strong translate="no">{state.name}</strong>
            {state.questionNumber && state.phase !== 'podium' && (
              <span className="count num" role="img" aria-label={`Frage ${state.questionNumber} von ${state.questionCount}`}>{state.questionNumber}&nbsp;/&nbsp;{state.questionCount}</span>
            )}
            <span className="score num" role="img" aria-label={`${formatNumber(state.score)} Punkte`}><Count value={state.score} /></span>
          </header>
          <main className="screen">
            {ended && state.phase !== 'podium' ? (
              <Message title="Spiel beendet" onAgain={again} />
            ) : (
              <Screen state={state} picker={<AvatarPicker value={state.avatar} onPick={pickAvatar} />} final={final} onAgain={ended ? again : undefined} />
            )}
          </main>
        </>
      )}
    </>
  );
}

const LOOK_UP = 'Augen nach vorne!';

function announcement(s: PlayerState, ended: boolean, final: boolean): string {
  if (s.phase === 'podium' && !final) return 'Gleich steht fest, wer gewinnt';
  if (s.phase === 'podium') return `Platz ${s.rank}, ${formatNumber(s.score)} Punkte`;
  if (ended) return 'Spiel beendet';
  if (s.phase === 'lobby') return 'Du bist dabei!';
  if (s.phase === 'media') return s.question?.media || s.question?.audio ? `Frage ${s.questionNumber}` : LOOK_UP;
  if (s.phase === 'slide') return [s.question?.text, s.question?.body].filter(Boolean).join('. ') || LOOK_UP;
  if (s.phase === 'intro') return s.question?.text || `Frage ${s.questionNumber}`;
  if (s.phase === 'answering') return s.answered ? 'Antwort ist da!' : 'Jetzt antworten';
  const r = s.result;
  if (!r) return s.phase === 'reveal' ? LOOK_UP : '';
  return `${resultTitle(r)} ${formatNumber(r.points)} Punkte. ${!r.correct && r.solution.length > 0 ? `Richtig: ${r.solution.join(', ')}. ` : ''}${s.rank ? `Platz ${s.rank}` : ''}`;
}

const resultTitle = (r: NonNullable<PlayerState['result']>) =>
  r.correct ? 'Richtig!' : r.answered ? 'Leider falsch' : 'Keine Antwort';

function usePreload(state?: PlayerState) {
  const index = state?.questionIndex ?? -1;
  const urls = state?.phase === 'intro' ? state.preload : undefined;
  const key = urls?.join('|');
  useEffect(() => {
    if (key === undefined) return;
    let active = true;
    const images = key.split('|').filter(Boolean).map((url) => {
      const img = new Image();
      img.src = url;
      return img.decode().catch(() => {});
    });
    void Promise.all(images).then(() => active && socket.emit('ready', index));
    return () => void (active = false);
  }, [key, index]);
}

function Join({ error, busy, picker, onJoin }: { error: string; busy: boolean; picker: ReactNode; onJoin: (pin: string, name: string) => void }) {
  const [pin, setPin] = useState(urlPin);
  const [name, setName] = useState('');
  const wrong = /\bName\b/.test(error) ? 'nickname' : 'pin';
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (error) (form.current!.querySelector<HTMLInputElement>(`[name=${wrong}]`) ?? form.current!.querySelector('input'))!.focus();
  }, [error]);
  const describe = (field: string) => ({ 'aria-invalid': !!error && field === wrong, 'aria-describedby': error ? 'join-error' : undefined });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onJoin(pin.trim(), name.trim());
  };
  return (
    <main className="join block b1">
      <h1><Logo size={72} /></h1>
      {picker}
      <form ref={form} onSubmit={submit}>
        {!urlPin && (
          <input {...describe('pin')} name="pin" aria-label="PIN" placeholder="PIN…" value={pin} onChange={(e) => setPin(e.target.value)} inputMode="numeric" autoComplete="off" maxLength={8} required autoFocus={desktop} />
        )}
        <input {...describe('nickname')} name="nickname" aria-label="Dein Name" placeholder="Dein Name…" value={name} onChange={(e) => setName(e.target.value)} maxLength={20} autoComplete="nickname" spellCheck={false} required autoFocus={desktop && !!urlPin} />
        {error && <p id="join-error" className="error" role="alert">{error}</p>}
        <button className="btn dark" disabled={busy}>{busy && <span className="spinner" />}Los</button>
      </form>
    </main>
  );
}

const Message = ({ title, text, icon, picture, color = 0, party, children, onAgain }: { title: string; picture?: ReactNode; party?: boolean; children?: ReactNode; text?: string; icon?: IconName; color?: number; onAgain?: () => void }) => (
  <div className={`message block b${color}`}>
    {party && <Confetti />}
    {picture}
    {icon && <span className="badge"><Icon name={icon} /></span>}
    <h1>{title}</h1>
    {text && <p className="pill">{text}</p>}
    {children}
    {onAgain && <button className="btn" onClick={onAgain}>Neues Spiel</button>}
  </div>
);

function Screen({ state, picker, final, onAgain }: { state: PlayerState; picker: ReactNode; final: boolean; onAgain?: () => void }) {
  switch (state.phase) {
    case 'lobby':
      return <Message picture={picker} title="Du bist dabei!" />;
    case 'slide': {
      const { text, body, media, audio } = state.question!;
      if (!text && !body && !media && !audio) return <Message color={state.questionIndex % 4} icon="eye" title={LOOK_UP} />;
      return (
        <div key={state.questionIndex} className={`message slide block b${state.questionIndex % 4}`}>
          {text && <h1>{text}</h1>}
          <MediaBox media={media} audio={audio} play />
          {body && <p className="body">{body}</p>}
        </div>
      );
    }
    case 'media': {
      const { media, audio } = state.question!;
      if (!media && !audio) return <Message color={state.questionIndex % 4} icon="eye" title={LOOK_UP} />;
      return <div key={state.questionIndex} className="media-first"><MediaBox media={media} audio={audio} play /></div>;
    }
    case 'intro':
      return <Message color={state.questionIndex % 4} title={state.question?.text || `Frage ${state.questionNumber}`} text={pointsLabel(state.question!.points)} />;
    case 'answering':
      return <Answering key={state.questionIndex} state={state} />;
    case 'reveal':
    case 'leaderboard':
      return <Result state={state} />;
    case 'podium':
      if (!final) return <Message color={1} title="Und gewonnen hat…" />;
      return (
        <Message party={state.rank! <= 3 && state.score > 0} color={1} picture={<Avatar value={state.avatar} />} title={`Platz ${state.rank}`} text={`${formatNumber(state.score)} Punkte`} onAgain={onAgain}>
          {state.stats && state.stats.answered > 0 && <OwnStats stats={state.stats} />}
        </Message>
      );
  }
}

/** Die eigenen Werte. Wer worin vorn liegt, zeigt nur der große Bildschirm. */
function OwnStats({ stats: s }: { stats: PlayerStats }) {
  const facts = [
    s.scored > 0 && { label: 'Richtig', value: `${s.correct}\u00a0/\u00a0${s.scored}` },
    s.averageMs !== undefined && { label: 'Pro Antwort', value: formatSeconds(s.averageMs / 1000) },
    s.scored > 0 && { label: 'Längste Serie', value: formatNumber(s.bestStreak) },
    s.fastest && { label: 'Schnellster Treffer', value: formatSeconds(s.fastest.ms / 1000, 2) },
  ].filter((f) => !!f);
  return (
    <dl className="own-stats">
      {facts.map((f, i) => <div key={f.label} style={{ animationDelay: `${500 + i * 100}ms` }}><dt>{f.label}</dt><dd className="num">{f.value}</dd></div>)}
    </dl>
  );
}

const pointsLabel = (p: 0 | 1 | 2) => (p === 2 ? 'Doppelte Punkte' : p === 0 ? 'Ohne Punkte' : undefined);

function Answering({ state }: { state: PlayerState }) {
  const q = state.question!;
  const remaining = useRemaining(state.remainingMs, state);
  const [sent, setSent] = useState(false);
  const [failed, setFailed] = useState(false);
  const answered = sent || state.answered;

  const send = (value: AnswerValue) => {
    smoothly(() => setSent(true));
    setFailed(false);
    socket.timeout(5000).emit('answer', { questionIndex: state.questionIndex, value }, (e, ok) => {
      if (e || !ok) {
        setSent(false);
        setFailed(true);
      }
    });
  };

  if (answered) return <Message color={1} icon="check" title="Antwort ist da!" />;
  return (
    <div className="answering">
      <TimeBar remaining={remaining} duration={state.durationMs} />
      <h1 className={q.text ? 'question' : 'sr'}>{q.text || `Frage ${state.questionNumber}`}</h1>
      <MediaBox media={q.type === 'pin' ? undefined : q.media} audio={q.audio} play={!q.mediaFirst} />
      {failed && <p className="error" role="alert">Nicht angekommen. Tippe noch einmal.</p>}
      <Answers question={q} disabled={remaining === 0} onAnswer={send} />
    </div>
  );
}

function Result({ state }: { state: PlayerState }) {
  const r = state.result;
  if (!r && state.phase === 'reveal') return <Message color={1} icon="eye" title={LOOK_UP} />;
  if (!r) return <Message title="Gleich geht’s weiter" />;
  return (
    <div className={`message block ${r.correct ? 'right' : 'wrong'}`}>
      <span className="badge"><Icon name={r.correct ? 'check' : 'close'} /></span>
      <h1>{resultTitle(r)}</h1>
      {r.points > 0 && <p className="gain num">+<Count value={r.points} from={0} /></p>}
      {!r.correct && r.solution.length > 0 && <p>Richtig: {r.solution.join(', ')}</p>}
      {r.streak > 1 && <p className="pill num">{r.streak} in Folge</p>}
      {state.rank && (
        <p className="pill num">
          Platz {state.rank}
          {r.ahead && <> · {formatNumber(r.ahead.points)} hinter {r.ahead.name}</>}
        </p>
      )}
    </div>
  );
}
