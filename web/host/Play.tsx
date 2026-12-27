import QRCode from 'qrcode';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { RECAP_NAMES, type ConnectionState, type DisplayMode, type HostPlayer, type HostState, type QuestionView, type RecapSize, type Reveal } from '../../shared/types.ts';
import { Avatar } from '../common/Avatar.tsx';
import { Areas, PinImage, placed } from '../common/PinImage.tsx';
import { GLIDE, reducedMotion, smoothly, useGlidingList } from '../common/motion.ts';
import { Count, formatNumber, Icon, MediaBox, Shape, SHAPE_NAMES, TimeBar, useRemaining } from '../common/ui.tsx';
import { socket } from './api.ts';
import { Cloud } from './Cloud.tsx';
import { Podium } from './Podium.tsx';
import { Recap } from './Recap.tsx';
import { recapPages } from './recapPages.ts';
import { playEnd, playJoin, playTick, sound } from './sounds.ts';
import { rememberMode, rememberRecap, startGame } from './startGame.ts';
import { ask, IconButton, Menu, MenuItem, Segmented, toast, toastError } from './widgets.tsx';

/** Eigenes Hintergrundbild, siehe .photo in style.css */
export const photo = (url?: string) => (url ? { className: 'photo', style: { '--photo': `url("${url}")` } as CSSProperties } : { className: '' });

export function Play({ game, connection }: { game: HostState; connection?: ConnectionState }) {
  const remaining = useRemaining(game.remainingMs, game);
  const [showJoin, setShowJoin] = useState(false);
  const [over, setOver] = useState(false);
  /** Seite der Statistik. Fehlt, solange das Podest zu sehen ist. */
  const [page, setPage] = useState<number>();
  const [muted, setMuted] = useState(sound.muted);
  useSounds(game, remaining);
  const pages = useMemo(() => (game.stats ? recapPages(game.stats, game.players, game.recap) : []), [game]);
  const last = Math.max(0, pages.length - 1);
  const recap = game.phase === 'podium' && page !== undefined && pages.length > 0 ? Math.min(page, last) : undefined;
  const turn = (to: number) => {
    if (to >= 0 && to <= last) smoothly(() => setPage(to), true, recap === undefined ? 'none' : to > recap ? 'next' : 'previous');
  };
  useEffect(() => {
    if (recap === undefined) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || document.querySelector('dialog[open]')) return;
      if (e.key === 'ArrowRight') turn(recap + 1);
      else if (e.key === 'ArrowLeft') turn(recap - 1);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [recap, last]);

  const at = { phase: game.phase, questionIndex: game.questionIndex };
  const asking = game.phase === 'media' || game.phase === 'intro' || game.phase === 'answering';
  const running = game.phase !== 'lobby' && game.phase !== 'podium';
  const again = () => {
    setOver(false);
    setPage(undefined);
    void startGame(game.quizId, game);
  };
  const end = async () => {
    if (running && !(await ask('Spiel für alle beenden?', 'Beenden', true))) return;
    socket.emit('action', { type: 'end' });
    location.hash = '#/';
  };

  return (
    <div className={`stage ${photo(game.background).className}`} style={photo(game.background).style}>
      {game.phase === 'lobby' || showJoin ? (
        <Lobby game={game} connection={connection} />
      ) : game.phase === 'slide' ? (
        <Slide key={game.questionIndex} question={game.question!} color={game.questionIndex % 4} play />
      ) : game.phase === 'media' ? (
        <main key={game.questionIndex} className="media-stage">
          <h1 className="sr">Frage {game.questionNumber}</h1>
          <MediaBox media={game.question!.media} audio={game.question!.audio} play onEnd={() => socket.emit('action', { type: 'next', ...at })} />
        </main>
      ) : game.phase === 'intro' ? (
        <main className={`intro block b${game.questionIndex % 4}`}>
          <h1 className="morph-question">{game.question!.text}</h1>
          <p className="tags">
            {game.question!.type === 'multi' && <span>Alle richtigen wählen</span>}
            {game.question!.multiple && <span>Mehrere möglich</span>}
            {game.question!.points !== 1 && <span>{game.question!.points === 2 ? 'Doppelte Punkte' : 'Ohne Punkte'}</span>}
          </p>
          <TimeBar remaining={remaining} duration={game.durationMs} />
          <p className="loading" role="status">{game.waitingForMedia && 'Bilder laden…'}</p>
        </main>
      ) : game.phase === 'answering' || game.phase === 'reveal' ? (
        <QuestionStage
          key={game.questionIndex}
          question={game.question!}
          reveal={game.reveal}
          playerCount={game.players.length}
          answered={game.answeredCount}
          remaining={game.phase === 'answering' ? remaining : undefined}
          duration={game.durationMs}
          live
        />
      ) : game.phase === 'leaderboard' ? (
        <Leaderboard players={game.players} />
      ) : recap !== undefined ? (
        <Recap key={game.gameId} pages={pages} index={recap} stats={game.stats!} players={game.players} />
      ) : (
        <Podium players={game.players} title={game.quizTitle} onDone={() => setOver(true)} />
      )}

      <footer className="controls">
        {game.phase !== 'podium' && <IconButton icon="exit" label="Spiel beenden" className="plain" onClick={end} />}
        {recap !== undefined && <span className="num" role="img" aria-label={`Seite ${recap + 1} von ${pages.length}`}>{recap + 1}&nbsp;/&nbsp;{pages.length}</span>}
        {game.phase !== 'podium' && game.questionNumber && <span className="num" role="img" aria-label={`Frage ${game.questionNumber} von ${game.questionCount}`}>{game.questionNumber}&nbsp;/&nbsp;{game.questionCount}</span>}
        {asking && <IconButton icon="skip" label="Frage überspringen" className="plain" onClick={() => socket.emit('action', { type: 'skip', ...at })} />}
        <span className="space" />
        {running && <IconButton icon="qr" label={showJoin ? 'Zurück zum Spiel' : 'Beitritt zeigen'} pressed={showJoin} className="plain" onClick={() => smoothly(() => setShowJoin(!showJoin))} />}
        <IconButton
          icon={muted ? 'mute' : 'sound'}
          label={muted ? 'Ton einschalten' : 'Ton ausschalten'}
          className="plain"
          onClick={() => {
            sound.muted = !muted;
            setMuted(!muted);
          }}
        />
        <IconButton
          icon="fullscreen"
          label="Vollbild"
          className="plain"
          onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(toastError)}
        />
        {game.phase !== 'podium' && (
          <button key={game.phase} className="btn primary next" autoFocus={game.phase !== 'answering'} disabled={game.players.length === 0} onClick={() => socket.emit('action', { type: 'next', ...at })}>
            {game.phase === 'lobby' ? 'Start' : game.phase === 'media' ? 'Zur Frage' : game.phase === 'answering' ? 'Auflösen' : 'Weiter'}
          </button>
        )}
        {/* Erst nach der Enthüllung, damit ein doppelter Klick auf „Weiter“ nicht gleich neu startet. */}
        {game.phase === 'podium' && over && recap === undefined && (
          <>
            <button className="btn finish" onClick={end}>Zur Übersicht</button>
            {pages.length > 0
              ? <button className="btn primary next" autoFocus onClick={() => turn(0)}>Statistik</button>
              : <button className="btn primary next" onClick={again}>Nochmal spielen</button>}
          </>
        )}
        {recap !== undefined && (
          <>
            {recap > 0 && <IconButton icon="back" label="Zurück" onClick={() => turn(recap - 1)} />}
            {recap === last && <button className="btn finish" onClick={end}>Zur Übersicht</button>}
            <button key={recap === last ? 'again' : 'on'} className="btn primary next" autoFocus={recap < last} onClick={recap === last ? again : () => turn(recap + 1)}>
              {recap === last ? 'Nochmal spielen' : 'Weiter'}
            </button>
          </>
        )}
      </footer>
    </div>
  );
}

function useSounds(game: HostState, remaining?: number) {
  const seconds = game.phase === 'answering' && remaining !== undefined ? Math.ceil(remaining / 1000) : undefined;
  const previous = useRef({ phase: game.phase, players: game.players.length });
  useEffect(() => {
    if (seconds !== undefined && seconds >= 1 && seconds <= 5) playTick();
  }, [seconds]);
  useEffect(() => {
    const old = previous.current;
    if (old.phase !== game.phase && game.phase === 'reveal') playEnd();
    if (game.phase === 'lobby' && game.players.length > old.players) playJoin();
    previous.current = { phase: game.phase, players: game.players.length };
  }, [game]);
}

function Lobby({ game, connection }: { game: HostState; connection?: ConnectionState }) {
  const [useLan, setUseLan] = useState(connection?.lan.enabled ?? false);
  const [qr, setQr] = useState('');
  const names = useRef<HTMLUListElement>(null);
  useGlidingList(names, game.players.map((p) => p.id).join());
  const tunnel = connection?.tunnel;
  const lan = connection?.lan;
  const base = useLan ? lan?.url : tunnel?.status === 'ready' ? tunnel.url : undefined;
  const link = base && `${base}/?pin=${game.pin}`;
  const hint = useLan ? lan?.message : tunnel?.message;
  const failed = !useLan && tunnel?.status === 'error';

  useEffect(() => {
    let active = true;
    setQr('');
    if (link) {
      void QRCode.toString(link, { type: 'svg', margin: 1, color: { dark: '#1c1b3a', light: '#ffffff' } }).then((svg) => active && setQr(`data:image/svg+xml,${encodeURIComponent(svg)}`));
    }
    return () => void (active = false);
  }, [link]);

  const showLan = () => {
    socket.emit('setLan', true);
    // Muss das WLAN erst geöffnet werden, bringt die Statusmeldung gleich den Übergang mit.
    smoothly(() => setUseLan(true), lan?.enabled);
  };
  const newLink = async () => {
    if (game.players.length > 0 && !(await ask('Neuer Link? Alle müssen mit gleichem Namen neu beitreten.', 'Neuer Link'))) return;
    setUseLan(false);
    socket.emit('restartTunnel');
  };
  const setRecap = (recap: RecapSize) => {
    rememberRecap(recap);
    socket.emit('action', { type: 'recap', recap });
  };
  const setMode = (mode: DisplayMode) => {
    rememberMode(mode);
    socket.emit('action', { type: 'mode', mode });
  };

  return (
    <main className="lobby block b0">
      <h1 className="sr">{game.quizTitle || 'Quiz'}: Lobby</h1>
      <section className="invite" aria-label="Beitreten">
        <div className="how">
          {link ? (
            <>
              <p className="url" translate="no">{base!.replace(/^https?:\/\//, '')}</p>
              <p className="pin num"><small>PIN</small>{game.pin.slice(0, 3)}&nbsp;{game.pin.slice(3)}</p>
            </>
          ) : (
            !hint && <p className="waiting" role="status"><span className="spinner" />Link wird erstellt…</p>
          )}
          {hint && <p role="alert">{hint}</p>}
          {useLan && link && <p className="muted">{game.phase === 'lobby' ? 'Nur im selben WLAN' : 'Im selben WLAN, mit gleichem Namen beitreten'}</p>}
          <div className="row">
            {failed && <button className="btn primary" onClick={showLan}><Icon name="wifi" />Im WLAN spielen</button>}
            {link && (
              <button className="btn" aria-label="Link kopieren" onClick={() => navigator.clipboard.writeText(link).then(() => toast('Link kopiert'), toastError)}><Icon name="copy" />Link</button>
            )}
            <Menu label="Verbindung">
              {useLan ? (
                <MenuItem icon="globe" onClick={() => smoothly(() => setUseLan(false))}>Internet-Link</MenuItem>
              ) : (
                <MenuItem icon="wifi" onClick={showLan}>WLAN-Link</MenuItem>
              )}
              <MenuItem icon="refresh" disabled={tunnel?.status === 'starting'} onClick={newLink}>Neuer Internet-Link</MenuItem>
              <MenuItem icon={game.locked ? 'unlock' : 'lock'} onClick={() => socket.emit('action', { type: 'lock', locked: !game.locked })}>
                {game.locked ? 'Beitritt öffnen' : 'Beitritt sperren'}
              </MenuItem>
            </Menu>
          </div>
        </div>
        {link && (qr ? <img className="qr" src={qr} alt="QR-Code zum Beitreten" width={640} height={640} /> : <div className="qr" />)}
      </section>

      {game.phase === 'lobby' && (
        <div className="lobby-options">
          <Segmented label="Auf den Handys" value={game.mode} options={[['classic', 'Nur Antworten'], ['full', 'Frage + Antworten']]} onChange={setMode} />
          <Segmented label="Statistik am Ende" value={game.recap} options={Object.entries(RECAP_NAMES) as [RecapSize, string][]} onChange={setRecap} />
        </div>
      )}

      <section className={`names ${game.players.length > 24 ? 'many' : ''}`} aria-label="Spieler">
        <h2 className="num">
          <Icon name={game.locked ? 'lock' : 'users'} />
          <span aria-live="polite">{game.players.length === 0 ? 'Warten auf Spieler…' : game.players.length}</span>
        </h2>
        <ul ref={names} translate="no">
          {game.players.map((p) => (
            <li key={p.id}>
              <button
                className={p.connected ? '' : 'away'}
                aria-label={`${p.name}${p.connected ? '' : ' (nicht verbunden)'} entfernen`}
                title={p.connected ? 'Entfernen' : 'Nicht verbunden, entfernen'}
                onClick={async () => {
                  if (await ask(`${p.name} entfernen?`, 'Entfernen', true)) socket.emit('action', { type: 'kick', playerId: p.id });
                }}
              >
                <Avatar value={p.avatar} />{p.name}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

interface StageProps {
  question: QuestionView;
  reveal?: Reveal;
  playerCount?: number;
  answered?: number;
  remaining?: number;
  duration?: number;
  /** false in der Vorschau des Editors */
  live?: boolean;
}

export function QuestionStage({ question: q, reveal, playerCount = 0, answered = 0, remaining, duration, live = false }: StageProps) {
  const order = reveal && q.type === 'puzzle' ? reveal.correct : q.choices.map((_, i) => i);
  const most = Math.max(1, ...(reveal?.counts ?? []));
  const right = (i: number) => reveal!.correct.includes(i);
  const wrong = (i: number) => q.type !== 'poll' && !right(i);
  return (
    <main className="question-stage">
      <h1 className={live ? 'morph-question' : ''}>{q.text || 'Frage'}</h1>
      <div className="middle">
        {!reveal && <div className="count num" role="timer" aria-label="Sekunden"><Beat value={Math.ceil((remaining ?? q.timeLimit * 1000) / 1000)} when={(n) => n <= 5} /></div>}
        {q.type === 'pin' && q.media?.kind === 'image' ? (
          <div className="media">
            <PinImage src={q.media.url}>
              {reveal?.pin && (
                <>
                  <Areas areas={reveal.pin.areas} />
                  {reveal.pin.answers.map((a, i) => <span key={i} className={`stuck ${a.correct ? 'hit' : ''}`} style={{ ...placed(a), animationDelay: `${300 + Math.min(i * 60, 1200)}ms` }}><Avatar value={a.avatar} /></span>)}
                </>
              )}
            </PinImage>
            {!reveal && <MediaBox audio={q.audio} play={live && !q.mediaFirst} />}
          </div>
        ) : reveal?.text ? (
          <Typed wrong={reveal.text.wrong} />
        ) : reveal?.words ? (
          <Cloud words={reveal.words} />
        ) : !reveal ? (
          <MediaBox media={q.media} audio={q.audio} play={live && !q.mediaFirst} />
        ) : reveal.counts.length > 0 ? (
          <div className="chart" role="img" aria-label={reveal.counts.map((n, i) => `${q.choices[i]?.text || SHAPE_NAMES[i]}: ${n}`).join(', ')}>
            {reveal.counts.map((n, i) => (
              <div key={i} className={`c${i} ${wrong(i) ? 'dim' : ''}`}>
                <span className="num">{n}</span>
                <div className="space"><div className="column" style={{ height: `${(n / most) * 100}%`, animationDelay: `${150 + i * 70}ms` }} /></div>
                <span className="foot">{right(i) ? <Icon name="check" /> : <Shape index={i} />}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="summary num"><Icon name="check" />{reveal.correctPlayers}&nbsp;/&nbsp;{playerCount}</p>
        )}
        {live && !reveal && <div className="count answered num"><b><Beat value={answered} when={(n) => n > 0} /></b><small>von {playerCount}<br />Antworten</small></div>}
      </div>
      {!reveal && live && <TimeBar remaining={remaining} duration={duration} />}
      {q.type === 'cloud' ? (
        !reveal && <p className="prompt"><Icon name="cloud" />Wort eintippen</p>
      ) : q.type === 'text' || q.type === 'pin' ? (
        reveal ? (
          <p className="tile c3 found"><Icon name="check" /><span className="text">{reveal.text?.solution}</span><span className="num">{reveal.correctPlayers}&nbsp;/&nbsp;{playerCount}</span></p>
        ) : (
          <p className="prompt"><Icon name={q.type} />{q.type === 'text' ? 'Antwort eintippen' : 'Ins Bild tippen'}</p>
        )
      ) : q.slider ? (
        <SliderStage slider={q.slider} reveal={reveal?.slider} />
      ) : (
        <ol className={`answers ${live && !reveal ? 'fresh' : ''} ${reveal && q.type === 'puzzle' ? 'in-order' : ''}`}>
          {order.map((i, pos) => (
            <li key={i} style={live ? { viewTransitionName: `answer-${i}` } : undefined} className={`tile c${i} ${reveal && q.type !== 'puzzle' && wrong(i) ? 'dim' : ''}`}>
              {reveal && q.type === 'puzzle' ? <b className="num">{pos + 1}</b> : <Shape index={i} />}
              {q.choices[i]!.image && <img src={q.choices[i]!.image} alt={q.choices[i]!.text ? '' : `Bild ${i + 1}`} />}
              <span className="text">{q.choices[i]!.text}</span>
              {reveal && q.type !== 'puzzle' && right(i) && <><Icon name="check" /><span className="sr">richtig</span></>}
            </li>
          ))}
        </ol>
      )}
    </main>
  );
}

/** Falsche Eingaben. Die Schrift schrumpft, bis auch viele lange auf den Bildschirm passen. */
function Typed({ wrong }: { wrong: NonNullable<Reveal['text']>['wrong'] }) {
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const box = list.current!;
    const fit = () => {
      for (let size = 1; size > 0.3; size -= 0.05) {
        box.style.setProperty('--fit', String(size));
        if (box.scrollHeight <= box.parentElement!.clientHeight) break;
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box.parentElement!);
    return () => observer.disconnect();
  }, [wrong]);
  return (
    <ul ref={list} className="typed" aria-label="Andere Antworten">
      {wrong.map((w, i) => <li key={w.text} style={{ animationDelay: `${150 + i * 60}ms` }}>{w.text}{w.count > 1 && <b className="num">{w.count}</b>}</li>)}
    </ul>
  );
}

export function Slide({ question: q, color, play = false }: { question: QuestionView; color: number; play?: boolean }) {
  return (
    <main className={`slide block b${color} ${q.media ? 'with-media' : ''}`}>
      {q.text && <h1>{q.text}</h1>}
      <MediaBox media={q.media} audio={q.audio} play={play} />
      {q.body && <p className="body">{q.body}</p>}
    </main>
  );
}

export function SliderStage({ slider: s, reveal }: { slider: NonNullable<QuestionView['slider']>; reveal?: Reveal['slider'] }) {
  const at = (v: number) => Math.min(100, Math.max(0, ((v - s.min) / (s.max - s.min)) * 100));
  return (
    <div className="scale">
      {reveal && <p className="solution num" style={{ left: `clamp(4rem, ${at(reveal.correct)}%, 100% - 4rem)` }}>{formatNumber(reveal.correct)}&nbsp;{s.unit}</p>}
      <div className="track">
        {reveal && (
          <>
            <div className="zone" style={{ left: `${at(reveal.correct - reveal.tolerance)}%`, right: `${100 - at(reveal.correct + reveal.tolerance)}%` }} />
            {reveal.answers.map((v, i) => <i key={i} style={{ left: `${at(v)}%` }} />)}
            <b style={{ left: `${at(reveal.correct)}%` }} />
          </>
        )}
      </div>
      <div className="ends num"><span>{formatNumber(s.min)}&nbsp;{s.unit}</span><span>{formatNumber(s.max)}&nbsp;{s.unit}</span></div>
    </div>
  );
}

/** Zahl, die bei jeder Änderung kurz pulsiert. */
const Beat = ({ value, when }: { value: number; when: (n: number) => boolean }) => (
  <span key={value} className={when(value) ? 'beat' : ''}>{value}</span>
);

function Leaderboard({ players }: { players: HostPlayer[] }) {
  const list = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    if (reducedMotion()) return;
    // Erst die alte Reihenfolge zeigen, dann gleitet jede Zeile auf ihren neuen Platz.
    const before = players.map((p, i) => ({ p, i })).sort((a, b) => a.p.previousRank - b.p.previousRank || a.i - b.i);
    const rows = [...list.current!.children] as HTMLElement[];
    const step = rows.length > 1 ? rows[1]!.offsetTop - rows[0]!.offsetTop : 0;
    rows.forEach((row, i) => {
      const old = Math.min(5, before.findIndex((x) => x.i === i));
      if (old === i) return;
      row.animate(
        [{ transform: `translateY(${(old - i) * step}px)`, opacity: old === 5 ? 0 : 1, zIndex: old > i ? 1 : 0 }, { transform: 'none', opacity: 1, zIndex: old > i ? 1 : 0 }],
        { duration: 800, delay: 700, easing: GLIDE, fill: 'backwards' },
      );
    });
  }, []);
  return (
    <main className="ranking block b1">
      <h1>Rangliste</h1>
      <ol ref={list} translate="no">
        {players.slice(0, 5).map((p, i) => (
          <li key={p.id} style={{ animationDelay: `${i * 60}ms` }}>
            <span className={`place num c${i}`}>{p.rank}</span>
            <Avatar value={p.avatar} />
            <strong>{p.name}</strong>
            {p.previousRank > p.rank && <span className="up num" role="img" aria-label={`${p.previousRank - p.rank} Plätze aufgestiegen`}>▲&nbsp;{p.previousRank - p.rank}</span>}
            <span className="num"><Count value={p.score} from={p.score - p.gained} /></span>
          </li>
        ))}
      </ol>
    </main>
  );
}
