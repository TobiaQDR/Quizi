import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { TYPE_NAMES, type GameStats, type HostPlayer } from '../../shared/types.ts';
import { Avatar } from '../common/Avatar.tsx';
import { Count, formatNumber, formatSeconds, Icon } from '../common/ui.tsx';
import { startRecapMusic } from './sounds.ts';
import type { DuoPage, Page, Placed, QuestionPage, RankingPage } from './recapPages.ts';

const delay = (ms: number) => ({ animationDelay: `${ms}ms` });

/** Statistik nach der Siegerehrung, eine Aussage pro Seite. Geblättert wird in der Fußleiste. */
export function Recap({ pages, index, stats, players }: { pages: Page[]; index: number; stats: GameStats; players: HostPlayer[] }) {
  const page = pages[index]!;
  const music = useRef<ReturnType<typeof startRecapMusic>>(undefined);
  const before = useRef(index);
  useEffect(() => {
    music.current = startRecapMusic();
    return () => music.current!.stop();
  }, []);
  useEffect(() => {
    if (index !== before.current) music.current!.turn(index > before.current);
    before.current = index;
  }, [index]);
  return (
    <main className={`recap block b${index % 4}`}>
      <div className="recap-progress" aria-hidden="true">
        {pages.map((p, i) => <span key={p.id} className={i <= index ? 'seen' : ''} />)}
      </div>
      {/* Bleibt stehen, damit Screenreader jede Seite vorlesen. */}
      <p className="sr" role="status">{spoken(page)}</p>
      <div key={page.id} className={`recap-page recap-${page.kind}`}>
        <header>
          <h1>{page.title}</h1>
          {page.caption && <p>{page.caption}</p>}
        </header>
        {page.kind === 'overview' ? <Overview stats={stats} />
          : page.kind === 'course' ? <Course stats={stats} players={players} />
          : page.kind === 'ranking' ? <Ranking page={page} />
          : page.kind === 'question' ? <Question page={page} />
          : page.kind === 'duo' ? <Duo page={page} />
          : page.kind === 'specialists' ? <Specialists stats={stats} players={players} />
          : <Table stats={stats} players={players} />}
      </div>
    </main>
  );
}

function names(leaders: Placed[]) {
  const all = leaders.map((e) => e.player.name);
  if (all.length > 3) return `${all.slice(0, 2).join(', ')} und ${all.length - 2} weitere`;
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} und ${all.at(-1)}` : all[0]!;
}

function spoken(page: Page) {
  if (page.kind === 'question') return [`${page.title}: ${page.text}`, page.answer, page.format(page.value), page.detail].filter(Boolean).join('. ');
  if (page.kind === 'duo') return `${page.title}. ${page.caption}: ${page.pair[0].name} und ${page.pair[1].name}, ${page.format(page.value)} ${page.detail}`;
  if (page.kind !== 'ranking') return page.title;
  const leaders = page.entries.filter((e) => e.place === 1);
  return `${page.title}. ${page.caption}: ${names(leaders)}, ${page.format(leaders[0]!.value)}`;
}

const duration = (s: number) => (s < 60 ? `${s}\u00a0s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}\u00a0min`);

function Overview({ stats }: { stats: GameStats }) {
  const correct = stats.players.reduce((n, p) => n + p.correct, 0);
  const scored = stats.players.reduce((n, p) => n + p.scored, 0);
  const facts = [
    { label: 'Antworten', value: stats.answers },
    ...(scored > 0 ? [{ label: 'davon richtig', value: Math.round((correct / scored) * 100), format: (n: number) => `${n}\u00a0%` }] : []),
    { label: 'pro Antwort', value: (stats.averageMs ?? 0) / 1000, digits: 1, format: (n: number) => formatSeconds(n) },
    { label: 'zusammen überlegt', value: Math.round(stats.totalMs / 1000), format: duration },
  ];
  return (
    <dl className="facts">
      {facts.map((f, i) => (
        <div key={f.label} style={delay(120 + i * 110)}>
          <dt>{f.label}</dt>
          <dd className="num"><Count from={0} value={f.value} digits={f.digits} format={f.format} /></dd>
        </div>
      ))}
    </dl>
  );
}

function Ranking({ page }: { page: RankingPage }) {
  const leaders = page.entries.filter((e) => e.place === 1);
  const rows = page.entries.slice(0, 5);
  const most = Math.max(...rows.map((e) => e.value)) || 1;
  return (
    <div className="recap-split">
      <section className="hero" translate="no">
        <div className="hero-faces">
          {leaders.slice(0, 3).map((e, i) => <span key={e.player.id} style={delay(150 + i * 90)}><Avatar value={e.player.avatar} /></span>)}
        </div>
        <h2>{names(leaders)}</h2>
        <p className="hero-value num"><Count from={0} value={leaders[0]!.value} digits={page.digits} format={page.format} /></p>
        {page.question && <p className="hero-question">„{page.question}“</p>}
      </section>
      {rows.length > 1 && (
        <ol className="recap-rows" translate="no">
          {rows.map((e, i) => (
            <li key={e.player.id} className={e.place === 1 ? 'first' : ''} style={delay(250 + i * 80)}>
              <span className="num">{e.place}</span>
              <Avatar value={e.player.avatar} />
              <div>
                <strong>{e.player.name}</strong>
                <span className="num">{page.format(e.value)}</span>
                <i aria-hidden="true"><b style={{ '--part': `${Math.max(2, (e.value / most) * 100)}%`, ...delay(350 + i * 80) } as CSSProperties} /></i>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Question({ page }: { page: QuestionPage }) {
  return (
    <div className="recap-question-body">
      <p className="quote">{page.text}</p>
      {page.answer && <p className="hero-answer">{page.answer}</p>}
      <p className="hero-value num"><Count from={0} value={page.value} digits={page.digits} format={page.format} /></p>
      {page.part !== undefined && <div className="share" aria-hidden="true"><b style={{ '--part': `${page.part}%`, ...delay(300) } as CSSProperties} /></div>}
      {page.detail && <p className="num">{page.detail}</p>}
    </div>
  );
}

function Duo({ page }: { page: DuoPage }) {
  const [a, b] = page.pair.map((p, i) => (
    <section key={p.id} className="hero" translate="no">
      <div className="hero-faces"><span style={delay(150 + i * 120)}><Avatar value={p.avatar} /></span></div>
      <h2>{p.name}</h2>
    </section>
  ));
  return (
    <div className="duo">
      {a}
      <div className="duo-middle num">
        <p className="hero-value"><Count from={0} value={page.value} format={page.format} /></p>
        <p>{page.detail}</p>
      </div>
      {b}
    </div>
  );
}

function Specialists({ stats, players }: { stats: GameStats; players: HostPlayer[] }) {
  return (
    <ul className="specialists">
      {stats.specialists.map((s, i) => {
        const player = players.find((p) => p.id === s.id);
        return player && (
          <li key={s.type} style={delay(150 + i * 80)}>
            <Avatar value={player.avatar} />
            <div><strong translate="no">{player.name}</strong><small><Icon name={s.type} /> {TYPE_NAMES[s.type]}</small></div>
            <span className="num">{s.correct}&nbsp;/&nbsp;{s.of}</span>
          </li>
        );
      })}
    </ul>
  );
}

const LINES = 5;
/** Platz, den eine Beschriftung mindestens braucht, in Prozent der Höhe */
const LABEL_GAP = 19;

/** Punktestand der besten fünf nach jeder Frage. */
function Course({ stats, players }: { stats: GameStats; players: HostPlayer[] }) {
  const { lines, labels, best } = useMemo(() => {
    const scores = new Map(stats.players.map((p) => [p.id, p.scores]));
    const top = players.slice(0, LINES).map((player) => ({ player, scores: [0, ...(scores.get(player.id) ?? [])] }));
    const most = Math.max(1, ...top.map((l) => l.scores.at(-1)!));
    // Farben hängen an der Person und nicht am Platz.
    const colors = [...top].sort((a, b) => (a.player.id < b.player.id ? -1 : 1)).map((l) => l.player.id);
    const all = top.map((l) => ({ ...l, color: colors.indexOf(l.player.id), end: 100 - (l.scores.at(-1)! / most) * 100 }));
    // Beschriftungen rücken auseinander, bis sich keine mehr überdeckt.
    const at = all.map((l) => l.end);
    for (let i = 1; i < at.length; i++) at[i] = Math.max(at[i]!, at[i - 1]! + LABEL_GAP);
    for (let i = at.length - 1, limit = 100; i >= 0; i--, limit -= LABEL_GAP) at[i] = Math.min(at[i]!, limit);
    return { lines: all, labels: at, best: most };
  }, []);
  const count = stats.questions.length;
  const every = Math.ceil(count / 12);
  return (
    <div className="course" role="img" aria-label={lines.map((l) => `${l.player.name}: ${formatNumber(l.player.score)} Punkte`).join(', ')}>
      <div className="plot">
        <div className="reveal">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {[0, 25, 50, 75, 100].map((y) => <path key={y} className="grid" d={`M0 ${y}H100`} />)}
            {[...lines].reverse().map((l) => (
              <polyline key={l.player.id} className={`line-${l.color}`} points={l.scores.map((s, i) => `${(i / count) * 100},${100 - (s / best) * 100}`).join(' ')} />
            ))}
          </svg>
        </div>
        {lines.map((l) => <i key={l.player.id} className={`end line-${l.color}`} style={{ top: `${l.end}%` }} />)}
      </div>
      <ol className="ends-list" translate="no">
        {lines.map((l, i) => (
          <li key={l.player.id} className={`line-${l.color}`} style={{ top: `${labels[i]}%`, ...delay(1350 + i * 70) }}>
            <Avatar value={l.player.avatar} />
            <div><strong>{l.player.name}</strong><span className="num">{formatNumber(l.player.score)}</span></div>
          </li>
        ))}
      </ol>
      <ol className="ticks num">
        <li className="unit">Frage</li>
        {stats.questions.map((q, i) => (i % every === every - 1 ? <li key={q.number} style={{ left: `${((i + 1) / count) * 100}%` }}>{q.number}</li> : null))}
      </ol>
    </div>
  );
}

function Table({ stats, players }: { stats: GameStats; players: HostPlayer[] }) {
  const own = new Map(stats.players.map((p) => [p.id, p]));
  const box = useRef<HTMLDivElement>(null);
  // Hier endet das „Weiter“. Der Fokus bleibt bei der Tabelle, damit ein Enter zu viel nichts neu startet.
  useEffect(() => box.current!.focus({ preventScroll: true }), []);
  return (
    // Bei vielen Spielern lässt sich die Tabelle auch mit der Tastatur scrollen.
    <div ref={box} className="recap-scroll" tabIndex={0} role="region" aria-label="Werte aller Spieler">
      <table>
        <thead>
          <tr><th scope="col">Platz</th><th scope="col">Name</th><th scope="col">Punkte</th><th scope="col">Richtig</th><th scope="col">Serie</th><th scope="col">Ø Zeit</th><th scope="col">Schnellste</th></tr>
        </thead>
        <tbody>
          {players.map((p, i) => {
            const s = own.get(p.id);
            return (
              <tr key={p.id} style={delay(Math.min(i, 12) * 45)}>
                <td className="num">{p.rank}</td>
                <th scope="row" translate="no"><span><Avatar value={p.avatar} /><strong>{p.name}</strong></span></th>
                <td className="num">{formatNumber(p.score)}</td>
                <td className="num">{s?.correct ?? 0}&nbsp;/&nbsp;{s?.scored ?? 0}</td>
                <td className="num">{s?.bestStreak ?? 0}</td>
                <td className="num">{s?.averageMs === undefined ? '–' : formatSeconds(s.averageMs / 1000)}</td>
                <td className="num">{s?.fastest ? formatSeconds(s.fastest.ms / 1000, 2) : '–'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
