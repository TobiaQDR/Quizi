import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  isScored,
  mediaView,
  MAX_CHOICES,
  MAX_TYPED,
  playable,
  questionProblems,
  TIME_LIMITS,
  TYPE_NAMES,
  type Choice,
  type FoundImage,
  type HostState,
  type Media,
  type Question,
  type QuestionType,
  type QuestionView,
  type Quiz,
} from '../../shared/types.ts';
import { GripIcon, moved, Sortable } from '../common/Sortable.tsx';
import { Icon, MediaBox, Shape, type IconName } from '../common/ui.tsx';
import { reducedMotion } from '../common/motion.ts';
import { api, mediaUrl, unsaved } from './api.ts';
import { PinEditor } from './PinEditor.tsx';
import { photo, QuestionStage, Slide, SliderStage } from './Play.tsx';
import { reportGif, useSettings } from './search.ts';
import { SearchDialog } from './SearchDialog.tsx';
import { startGame } from './startGame.ts';
import { Dialog, IconButton, Menu, MenuItem, Segmented, toast, toastError } from './widgets.tsx';

const scaleProblems = (q: Question) => (q.type === 'slider' ? questionProblems({ ...q, text: '-' }) : []);
const newId = () => crypto.randomUUID();
const emptyChoice = (): Choice => ({ text: '', correct: false });
const TYPES = Object.keys(TYPE_NAMES) as QuestionType[];

/** Mindestens vier Felder anbieten. Leere zählen im Spiel nicht. */
const padded = (choices: Choice[], length = 4) => [...choices, ...Array.from({ length: Math.max(0, length - choices.length) }, emptyChoice)];

/** Wechselt den Typ und behält, was sich übernehmen lässt. */
function withType(q: Question, type: QuestionType): Question {
  const next: Question = { ...q, type };
  if (type === 'text') {
    // Aus einer Auswahlfrage werden die richtigen Antworten übernommen.
    next.accepted ??= q.type === 'truefalse' ? [] : q.choices.filter((c) => c.correct && c.text.trim()).map((c) => c.text.slice(0, MAX_TYPED));
  } else if (type === 'pin' || type === 'cloud' || type === 'slide') {
    return next;
  } else if (type === 'slider') {
    next.slider ??= { min: 0, max: 100, step: 1, correct: 50, tolerance: 10, unit: '' };
  } else if (type === 'truefalse') {
    next.choices = [{ text: 'Wahr', correct: true }, { text: 'Falsch', correct: false }];
  } else if (q.type === 'truefalse') {
    next.choices = [];
  }
  return next;
}

const newQuestion = (type: QuestionType): Question =>
  withType({ id: newId(), type: 'quiz', text: '', timeLimit: type === 'text' || type === 'pin' ? 30 : 20, points: 1, choices: [] }, type);

function questionView(quizId: string, raw: Question): QuestionView {
  const q = playable(raw);
  return {
    type: q.type,
    points: q.points,
    timeLimit: q.timeLimit,
    text: q.text,
    media: mediaView(q.media, (file) => mediaUrl(quizId, file)),
    audio: q.audio && mediaUrl(quizId, q.audio),
    body: q.body,
    multiple: q.multiple,
    choices: q.choices.map((c) => ({ text: c.text, image: c.image && mediaUrl(quizId, c.image) })),
    slider: q.type === 'slider' ? q.slider : undefined,
  };
}

/** Speichert kurz nach jeder Änderung, immer nur einen Vorgang gleichzeitig. */
function useAutosave(quiz: Quiz | undefined) {
  const [status, setStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const latest = useRef<Quiz>(undefined);
  const saved = useRef<Quiz>(undefined);
  const running = useRef<Promise<boolean>>(undefined);

  const flush = useCallback((): Promise<boolean> => {
    // Ohne diesen Ausstieg liefe der Block unten synchron durch, und sein erledigtes Versprechen bliebe für immer in running stehen.
    if (!running.current && latest.current === saved.current) {
      setStatus('saved');
      return Promise.resolve(true);
    }
    running.current ??= (async () => {
      try {
        while (latest.current && latest.current !== saved.current) {
          const current = latest.current;
          await api.save(current);
          saved.current = current;
        }
        setStatus('saved');
        return true;
      } catch (e) {
        toastError(e);
        setStatus('error');
        return false;
      } finally {
        running.current = undefined;
      }
    })();
    return running.current;
  }, []);

  useEffect(() => {
    if (!quiz) return;
    latest.current = quiz;
    saved.current ??= quiz;
    if (quiz === saved.current) return;
    setStatus('saving');
    const timer = setTimeout(flush, 500);
    return () => clearTimeout(timer);
  }, [quiz, flush]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (latest.current === saved.current) return;
      void flush();
      e.preventDefault();
    };
    addEventListener('beforeunload', warn);
    unsaved.save = flush;
    return () => {
      unsaved.save = async () => undefined;
      removeEventListener('beforeunload', warn);
      void flush();
    };
  }, [flush]);

  return { status, flush };
}

export function Editor({ id, initial, start, game }: { id: string; initial?: Quiz; start: number; game: HostState | null }) {
  const [quiz, setQuiz] = useState(initial);
  const [selected, setSelected] = useState(Math.max(0, start));
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(false);
  /** Erst nach einem Startversuch anzeigen, was fehlt. */
  const [showProblems, setShowProblems] = useState(false);
  const { status, flush } = useAutosave(quiz);
  /** In schmalen Fenstern klappen die Einstellungen von rechts herein, siehe style.css. */
  const side = useRef<HTMLElement>(null);
  useEffect(() => {
    const wide = matchMedia('(min-width: 901px)');
    const close = () => side.current?.hidePopover();
    wide.addEventListener('change', close);
    return () => wide.removeEventListener('change', close);
  }, []);

  useEffect(() => {
    if (!initial) api.get(id).then(setQuiz, (e) => setError(e.message));
  }, [id]);

  const count = quiz?.questions.length ?? 0;
  const index = Math.min(selected, count - 1);
  useEffect(() => {
    if (index >= 0) history.replaceState(null, '', `#/edit/${id}/${index + 1}`);
    document.querySelector('.entry.current')?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [id, index]);

  if (!quiz) {
    return (
      <div className="empty">
        {error ? <h2>{error}</h2> : <span className="spinner" role="status" aria-label="Wird geladen" />}
        <a className="btn" href="#/">Zur Übersicht</a>
      </div>
    );
  }

  const setQuestions = (change: (list: Question[]) => Question[]) =>
    setQuiz((old) => old && { ...old, questions: change(old.questions) });
  const update = (questionId: string, change: (q: Question) => Question) =>
    setQuestions((list) => list.map((q) => (q.id === questionId ? change(q) : q)));
  const move = (from: number, to: number) => {
    setQuestions((list) => moved(list, from, to));
    // Die geöffnete Frage bleibt geöffnet, auch wenn sie durch das Ziehen den Platz wechselt.
    const open = quiz.questions[index]?.id;
    setSelected(Math.max(0, moved(quiz.questions, from, to).findIndex((x) => x.id === open)));
  };
  const insert = (q: Question, at: number) => {
    setQuestions((list) => list.toSpliced(at, 0, q));
    setSelected(at);
  };
  const remove = (q: Question, at: number) => {
    setQuestions((list) => list.filter((x) => x.id !== q.id));
    toast('Frage gelöscht', () => insert(q, at));
  };
  const timeForAll = (timeLimit: number) => {
    const before = new Map(quiz.questions.map((x) => [x.id, x.timeLimit]));
    setQuestions((list) => list.map((x) => ({ ...x, timeLimit })));
    toast(`Alle Fragen: ${timeLimit} Sekunden`, () => setQuestions((list) => list.map((x) => ({ ...x, timeLimit: before.get(x.id) ?? x.timeLimit }))));
  };
  const play = async () => {
    const broken = quiz.questions.findIndex((x) => questionProblems(x).length > 0);
    if (broken >= 0) {
      setSelected(broken);
      setShowProblems(true);
      return;
    }
    if (await flush()) await startGame(quiz.id, game);
  };

  const q = quiz.questions[index];
  const backdrop = photo(quiz.background && mediaUrl(quiz.id, quiz.background));
  // Fehler der Skala stehen immer direkt bei den Zahlen.
  const problems = q && showProblems ? questionProblems(q).filter((p) => !scaleProblems(q).includes(p)) : [];
  const addItems = TYPES.map((t) => (
    <MenuItem key={t} icon={t} onClick={() => insert(newQuestion(t), index + 1)}>{TYPE_NAMES[t]}</MenuItem>
  ));

  return (
    <div className="editor">
      <a className="skip btn dark" href="#frage" onClick={(e) => { e.preventDefault(); document.querySelector<HTMLElement>('.question-text')?.focus(); }}>Zur Frage</a>
      <h1 className="sr">Quiz bearbeiten</h1>
      <header className="top">
        <a className="btn icon-only plain" href="#/" aria-label="Zur Übersicht" title="Zur Übersicht"><Icon name="back" /></a>
        <input
          className="title"
          name="quiz-title"
          autoComplete="off"
          aria-label="Titel des Quiz"
          placeholder="Titel…"
          maxLength={150}
          value={quiz.title}
          onChange={(e) => setQuiz({ ...quiz, title: e.target.value })}
        />
        <span className={`save ${status}`} role="status">
          {status === 'error' ? <button className="btn danger" onClick={flush}>Erneut speichern</button> : status === 'saved' ? 'Gespeichert' : 'Speichert…'}
        </span>
        {q && <button className="btn side-toggle" popoverTarget="einstellungen" aria-label="Einstellungen" title="Einstellungen"><Icon name="settings" /><span className="btn-text">Einstellungen</span></button>}
        <button className="btn show-preview" disabled={!q} aria-label="Vorschau" title="Vorschau" onClick={() => setPreview(true)}><Icon name="eye" /><span className="btn-text">Vorschau</span></button>
        <button className="btn primary" disabled={!q} aria-label="Spielen" title="Spielen" onClick={play}><Icon name="play" /><span className="btn-text">Spielen</span></button>
      </header>

      <nav className="questions" aria-label="Fragen">
        <Sortable items={quiz.questions} itemKey={(item) => item.id} itemLabel={(_, i) => `Frage ${i + 1}`} onMove={move}>
          {(item, i, { pointer, grip }) => (
            <div className={`entry ${i === index ? 'current' : ''}`} {...pointer}>
              <span className="grip" {...grip}><span className="num" aria-hidden="true">{i + 1}</span><GripIcon /></span>
              <button aria-current={i === index} title={item.text || TYPE_NAMES[item.type]} aria-label={`Frage ${i + 1}: ${item.text || TYPE_NAMES[item.type]}`} onClick={() => setSelected(i)}>
                <Thumbnail quizId={quiz.id} q={item} />
              </button>
            </div>
          )}
        </Sortable>
        <div className="add-bar"><Menu label="Frage hinzufügen" text="Frage" icon="plus" two className="dark add">{addItems}</Menu></div>
      </nav>

      {q ? (
        <>
          <Canvas key={q.id} backdrop={backdrop} quizId={quiz.id} q={q} problems={problems} onChange={(change) => update(q.id, change)} />
          <aside ref={side} id="einstellungen" popover="auto" aria-label="Einstellungen">
            <header className="side-head">
              <h2>Einstellungen</h2>
              <IconButton icon="close" label="Schließen" className="plain" onClick={() => side.current!.hidePopover()} />
            </header>
            <Settings q={q} onChange={(change) => update(q.id, change)} onTimeForAll={q.type !== 'slide' && quiz.questions.some((x) => x.type !== 'slide' && x.timeLimit !== q.timeLimit) ? () => timeForAll(q.timeLimit) : undefined} />
            <Background quiz={quiz} onChange={(background) => setQuiz((old) => old && { ...old, background })} />
            <div className="aside-actions">
              <button className="btn" onClick={() => { side.current!.hidePopover(); insert({ ...structuredClone(q), id: newId() }, index + 1); }}><Icon name="copy" />Duplizieren</button>
              <button className="btn danger-text" onClick={() => { side.current!.hidePopover(); remove(q, index); }}><Icon name="trash" />Löschen</button>
            </div>
          </aside>
        </>
      ) : (
        <main className="empty pick">
          <h2>Womit fängst du an?</h2>
          <div className="types">
            {TYPES.map((t, i) => (
              <button key={t} className={`tile c${i % 6}`} onClick={() => insert(newQuestion(t), 0)}><Icon name={t} />{TYPE_NAMES[t]}</button>
            ))}
          </div>
        </main>
      )}

      {preview && q && (
        <Dialog title="Vorschau" wide onClose={() => setPreview(false)}>
          <div className={`preview ${backdrop.className}`} style={backdrop.style}>{q.type === 'slide' ? <Slide question={questionView(quiz.id, q)} color={index % 4} /> : <QuestionStage question={questionView(quiz.id, q)} />}</div>
        </Dialog>
      )}
    </div>
  );
}

function Thumbnail({ quizId, q }: { quizId: string; q: Question }) {
  const answers = playable(q).choices;
  const media = mediaView(q.media, (file) => mediaUrl(quizId, file));
  return (
    <span className="thumb">
      <span className="thumb-text">{q.text || TYPE_NAMES[q.type]}</span>
      {media?.kind === 'image' ? <img src={media.url} alt="" width={64} height={36} /> : <Icon name={q.media ? 'video' : q.audio ? 'audio' : q.type} />}
      <span className="thumb-bars">{answers.map((_, i) => <i key={i} className={`c${i}`} />)}</span>
      {questionProblems(q).length > 0 && <span className="warn" title={questionProblems(q).join(', ')}>!</span>}
    </span>
  );
}

type FormProps = { quizId: string; q: Question; onChange: (change: (q: Question) => Question) => void };

function Settings({ q, onChange, onTimeForAll }: Omit<FormProps, 'quizId'> & { onTimeForAll?: () => void }) {
  const set = (part: Partial<Question>) => onChange((old) => ({ ...old, ...part }));
  const times = TIME_LIMITS.includes(q.timeLimit) ? TIME_LIMITS : [...TIME_LIMITS, q.timeLimit].sort((a, b) => a - b);
  return (
    <>
      <label className="field">
        Fragetyp
        <select name="type" value={q.type} onChange={(e) => onChange((old) => withType(old, e.target.value as QuestionType))}>
          {TYPES.map((t) => <option key={t} value={t}>{TYPE_NAMES[t]}</option>)}
        </select>
      </label>
      {q.type !== 'slide' && <>
      <label className="field">
        Zeit
        <select name="time" value={q.timeLimit} onChange={(e) => set({ timeLimit: Number(e.target.value) })}>
          {times.map((t) => <option key={t} value={t}>{t}&nbsp;Sekunden</option>)}
        </select>
      </label>
      {onTimeForAll && <button className="btn for-all" onClick={onTimeForAll}>Zeit für alle Fragen</button>}
      {q.type === 'poll' && <Segmented label="Auswahl" value={q.multiple ? 'many' : 'one'} options={[['one', 'Eine Antwort'], ['many', 'Mehrere']]} onChange={(v) => set({ multiple: v === 'many' })} />}
      {isScored(q.type) && <Segmented label="Punkte" value={q.points} options={[[0, 'Keine'], [1, 'Normal'], [2, 'Doppelt']]} onChange={(points) => set({ points })} />}
      {(q.media || q.audio) && (
        <Segmented label="Medien" value={q.mediaFirst ? 'first' : 'with'} options={[['with', 'Mit der Frage'], ['first', 'Vor der Frage']]} onChange={(when) => set({ mediaFirst: when === 'first' })} />
      )}
      </>}
    </>
  );
}

function Background({ quiz, onChange }: { quiz: Quiz; onChange: (file?: string) => void }) {
  const { busy, upload } = useUpload(quiz.id);
  const settings = useSettings();
  const [searching, setSearching] = useState(false);
  return (
    <fieldset className="field background">
      <legend>Hintergrund</legend>
      <div className="row">
        {quiz.background && <img src={mediaUrl(quiz.id, quiz.background)} alt="Aktueller Hintergrund" width={80} height={45} />}
        <FileButton text accept={IMAGES} label={quiz.background ? 'Ändern' : 'Bild'} name="Hintergrundbild" icon="image" disabled={busy} onFile={(f) => upload(f, onChange)} />
        {settings?.pixabay.enabled && <IconButton icon="search" label="Hintergrund suchen" onClick={() => setSearching(true)} />}
        {quiz.background && <IconButton icon="trash" label="Hintergrund entfernen" className="plain" onClick={() => onChange(undefined)} />}
      </div>
      {searching && <SearchDialog source="pixabay" wide onPick={async (i) => onChange(await api.savePixabay(quiz.id, i.url))} onClose={() => setSearching(false)} />}
    </fieldset>
  );
}

function Canvas({ quizId, q, problems, backdrop, onChange }: FormProps & { problems: string[]; backdrop: ReturnType<typeof photo> }) {
  return (
    <main className={`canvas ${backdrop.className}`} style={backdrop.style}>
      <textarea
        className="question-text"
        name="question"
        autoComplete="off"
        aria-label={q.type === 'slide' ? 'Überschrift' : 'Frage'}
        placeholder={q.type === 'slide' ? 'Überschrift…' : 'Frage eingeben…'}
        rows={1}
        maxLength={500}
        value={q.text}
        autoFocus={!q.text}
        onChange={(e) => onChange((old) => ({ ...old, text: e.target.value }))}
      />
      {problems.length > 0 && <p className="problems" role="alert">{problems.join(' · ')}</p>}
      <MediaEditor quizId={quizId} q={q} onChange={onChange} />
      {q.type === 'slider' ? (
        <SliderEditor q={q} onChange={onChange} />
      ) : q.type === 'text' ? (
        <AcceptedEditor q={q} onChange={onChange} />
      ) : q.type === 'slide' ? (
        <textarea className="question-text slide-body" name="body" aria-label="Text" placeholder="Text (optional)…" rows={3} maxLength={1000} value={q.body ?? ''} onChange={(e) => onChange((old) => ({ ...old, body: e.target.value }))} />
      ) : q.type !== 'pin' && q.type !== 'cloud' && (
        <ChoicesEditor quizId={quizId} q={q} onChange={onChange} />
      )}
    </main>
  );
}

function useUpload(quizId: string) {
  const [busy, setBusy] = useState(false);
  const upload = async (file: File, done: (name: string) => void) => {
    setBusy(true);
    try {
      done(await api.upload(quizId, file));
    } catch (e) {
      toastError(e);
    }
    setBusy(false);
  };
  return { busy, upload };
}

/** Dateiauswahl für Menüs, in denen kein eigenes Eingabefeld Platz hat. */
function pickFile(accept: string, onFile: (f: File) => void) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept });
  input.onchange = () => input.files?.[0] && onFile(input.files[0]);
  input.click();
}

function FileButton({ accept, label, name = label, icon, text, className = '', disabled, onFile }: {
  accept: string;
  label: string;
  /** Falls die Beschriftung allein nicht sagt, was gewählt wird */
  name?: string;
  icon: IconName;
  text?: boolean;
  className?: string;
  disabled?: boolean;
  onFile: (f: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className={`btn ${text ? '' : 'icon-only'} ${className}`}
        aria-label={name === label && text ? undefined : name === label ? label : `${name}: ${label}`}
        title={text ? undefined : label}
        disabled={disabled}
        onClick={() => input.current!.click()}
      >
        <Icon name={icon} />
        {text && label}
      </button>
      <input
        ref={input}
        type="file"
        accept={accept}
        aria-label={`${name} wählen`}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onFile(file);
        }}
      />
    </>
  );
}

const IMAGES = 'image/jpeg,image/png,image/gif,image/webp,image/avif';

function MediaEditor({ quizId, q, onChange }: FormProps) {
  const { busy, upload } = useUpload(quizId);
  const [youtube, setYoutube] = useState(false);
  const settings = useSettings();
  const [searching, setSearching] = useState<'pixabay' | 'klipy'>();
  const setMedia = (media?: Media) => onChange((old) => ({ ...old, media, pin: undefined }));
  const setAudio = (audio?: string) => onChange((old) => ({ ...old, audio }));
  const onFile = (file: File) =>
    upload(file, (name) => {
      if (file.type.startsWith('audio/')) setAudio(name);
      else setMedia({ kind: file.type.startsWith('video/') ? 'video' : 'image', file: name });
    });
  const pick = async (image: FoundImage, query: string) => {
    if (searching === 'pixabay') return setMedia({ kind: 'image', file: await api.savePixabay(quizId, image.url) });
    setMedia({ kind: 'gif', url: image.url });
    reportGif(image.id, query);
  };
  const view = questionView(quizId, q);
  const yt = q.media?.kind === 'youtube' ? q.media : undefined;

  return (
    <section
      className={`media-editor ${q.media ? 'filled' : ''}`}
      aria-label="Medien"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const file = e.dataTransfer.files[0];
        if (file) void onFile(file);
      }}
    >
      {q.media && (
        <div className="media-item">
          {q.type === 'pin' && view.media?.kind === 'image' ? (
            <PinEditor src={view.media.url} areas={q.pin ?? []} onChange={(pin) => onChange((old) => ({ ...old, pin }))} />
          ) : (
            <MediaBox media={view.media} play={false} />
          )}
          <div className="media-tools">
            {yt && <button className="btn" onClick={() => setYoutube(true)}>Ausschnitt</button>}
            <IconButton icon="trash" label={q.media.kind === 'image' ? 'Bild entfernen' : q.media.kind === 'gif' ? 'GIF entfernen' : 'Video entfernen'} onClick={() => setMedia(undefined)} />
          </div>
        </div>
      )}
      {q.audio && (
        <div className="audio-item">
          <audio src={view.audio} controls />
          <IconButton icon="trash" label="Audio entfernen" onClick={() => setAudio(undefined)} />
        </div>
      )}
      <div className="media-add">
        {busy ? (
          <span className="spinner" role="status" aria-label="Datei wird gespeichert" />
        ) : (
          <>
            {!q.media && (
              <>
                <FileButton text accept={IMAGES} label="Bild" icon="image" onFile={onFile} />
                {settings?.pixabay.enabled && <button type="button" className="btn" onClick={() => setSearching('pixabay')}><Icon name="search" />Bildersuche</button>}
                {settings?.klipy.enabled && <button type="button" className="btn" onClick={() => setSearching('klipy')}><Icon name="gif" />GIF</button>}
                {q.type !== 'pin' && <>
                <FileButton text accept="video/mp4,video/webm" label="Video" icon="video" onFile={onFile} />
                <button type="button" className="btn" onClick={() => setYoutube(true)}><Icon name="youtube" /><span translate="no">YouTube</span></button>
                </>}
              </>
            )}
            {!q.audio && <FileButton text accept="audio/*" label="Audio" icon="audio" onFile={onFile} />}
          </>
        )}
      </div>
      {searching && <SearchDialog key={searching} source={searching} onPick={pick} onClose={() => setSearching(undefined)} />}
      {youtube && <YoutubeDialog current={yt} onClose={() => setYoutube(false)} onSave={setMedia} />}
    </section>
  );
}

function parseYoutube(input: string): { videoId: string; start?: number } | undefined {
  const text = input.trim();
  const id = text.match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})(?![\w-])/)?.[1] ?? text.match(/^[\w-]{11}$/)?.[0];
  if (!id) return undefined;
  const t = text.match(/[?&#](?:t|start)=(?:(\d+)h)?(?:(\d+)m)?(\d+)?s?/);
  const start = t ? Number(t[1] ?? 0) * 3600 + Number(t[2] ?? 0) * 60 + Number(t[3] ?? 0) : 0;
  return { videoId: id, start: start || undefined };
}

function YoutubeDialog({ current, onClose, onSave }: { current?: Extract<Media, { kind: 'youtube' }>; onClose: () => void; onSave: (m: Media) => void }) {
  const [link, setLink] = useState(current ? `https://youtu.be/${current.videoId}` : '');
  const [start, setStart] = useState(String(current?.start ?? ''));
  const [end, setEnd] = useState(String(current?.end ?? ''));
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const seconds = (v: string) => (v === '' ? undefined : Math.min(86400, Math.max(0, Number(v))));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const yt = parseYoutube(link);
    if (!yt) {
      input.current!.focus();
      return setError('Kein gültiger YouTube-Link');
    }
    onSave({ kind: 'youtube', videoId: yt.videoId, start: seconds(start) ?? yt.start, end: seconds(end) });
    (e.currentTarget as HTMLElement).closest('dialog')!.close();
  };
  return (
    <Dialog title="YouTube" onClose={onClose}>
      <form onSubmit={submit}>
        <label className="field">
          Link
          <input ref={input} type="text" inputMode="url" name="youtube-link" autoComplete="off" spellCheck={false} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://youtu.be/…" required autoFocus aria-invalid={!!error} aria-describedby={error ? 'yt-error' : undefined} />
        </label>
        {error && <p id="yt-error" className="error" role="alert">{error}</p>}
        <div className="settings">
          <label className="field">Start (Sek.)<input type="number" name="start" autoComplete="off" min={0} value={start} onChange={(e) => setStart(e.target.value)} /></label>
          <label className="field">Ende (Sek.)<input type="number" name="end" autoComplete="off" min={0} value={end} onChange={(e) => setEnd(e.target.value)} /></label>
        </div>
        <button className="btn dark big">Übernehmen</button>
      </form>
    </Dialog>
  );
}

function ChoicesEditor({ quizId, q, onChange }: FormProps) {
  const { busy, upload } = useUpload(quizId);
  const settings = useSettings();
  const [searching, setSearching] = useState<number>();
  const puzzle = q.type === 'puzzle';
  const fixed = q.type === 'truefalse';
  const fill = (list: Choice[]) => (fixed ? list : padded(list));
  const choices = fill(q.choices);
  const setChoices = (change: (c: Choice[]) => Choice[]) => onChange((old) => ({ ...old, choices: change(fill(old.choices)) }));
  const setChoice = (i: number, part: Partial<Choice>) =>
    setChoices((list) => list.map((c, x) => (x === i ? { ...c, ...part } : c)));
  const mark = (i: number) =>
    fixed ? setChoices((list) => list.map((c, x) => ({ ...c, correct: x === i }))) : setChoice(i, { correct: !choices[i]!.correct });

  return (
    <section className="choices" aria-label={puzzle ? 'Antworten in richtiger Reihenfolge' : 'Antworten'}>
      <Sortable
        className={puzzle ? 'column' : 'grid'}
        grid={!puzzle}
        items={choices}
        itemKey={(_, i) => i}
        itemLabel={(_, i) => `Antwort ${i + 1}`}
        disabled={fixed}
        onMove={(from, to) => setChoices((list) => moved(list, from, to))}
      >
        {(c, i, { pointer, grip }) => (
          <div className={`choice tile c${i} ${!fixed && !c.text && !c.image ? 'blank' : ''}`}>
            {fixed ? <Shape index={i} /> : <span className="grip" {...pointer} {...grip}>{puzzle ? <b className="num">{i + 1}</b> : <Shape index={i} />}<GripIcon /></span>}
            {c.image && <img src={mediaUrl(quizId, c.image)} alt="" width={56} height={42} />}
            <input
              name={`answer-${i + 1}`}
              autoComplete="off"
              aria-label={`Antwort ${i + 1}`}
              placeholder={`Antwort ${i + 1}${i > 1 ? ' (optional)' : ''}…`}
              maxLength={200}
              value={c.text}
              onChange={(e) => setChoice(i, { text: e.target.value })}
            />
            {!fixed &&
              (c.image ? (
                <IconButton icon="trash" label={`Bild von Antwort ${i + 1} entfernen`} className="on-tile" onClick={() => setChoice(i, { image: undefined })} />
              ) : settings?.pixabay.enabled ? (
                <Menu label={`Bild für Antwort ${i + 1}`} icon="image" className="on-tile">
                  <MenuItem icon="folder" onClick={() => pickFile(IMAGES, (f) => upload(f, (image) => setChoice(i, { image })))}>Vom PC</MenuItem>
                  <MenuItem icon="search" onClick={() => setSearching(i)}>Bildersuche</MenuItem>
                </Menu>
              ) : (
                <FileButton accept={IMAGES} label={`Bild für Antwort ${i + 1}`} icon="image" className="on-tile" disabled={busy} onFile={(f) => upload(f, (image) => setChoice(i, { image }))} />
              ))}
            {!puzzle && q.type !== 'poll' && (
              <button
                type="button"
                className={`mark ${c.correct ? 'on' : ''}`}
                aria-pressed={c.correct}
                aria-label={`Antwort ${i + 1} ist richtig`}
                title="Richtige Antwort"
                onClick={() => mark(i)}
              >
                <Icon name="check" />
              </button>
            )}
          </div>
        )}
      </Sortable>
      {searching !== undefined && (
        <SearchDialog source="pixabay" onPick={async (found) => {
          const image = await api.savePixabay(quizId, found.url);
          setChoice(searching, { image });
        }} onClose={() => setSearching(undefined)} />
      )}
      {!fixed && choices.length < MAX_CHOICES && (
        <button className="btn more-answers" onClick={() => setChoices((list) => padded(list, puzzle ? list.length + 1 : MAX_CHOICES))}><Icon name="plus" />Mehr Antworten</button>
      )}
    </section>
  );
}

/** Gültige Schreibweisen. Kleine Tippfehler verzeiht die Wertung von selbst. */
function AcceptedEditor({ q, onChange }: Omit<FormProps, 'quizId'>) {
  const list = q.accepted ?? [];
  const fields = [...list, ...Array.from({ length: Math.max(0, 2 - list.length) }, () => '')];
  const set = (next: string[]) => onChange((old) => ({ ...old, accepted: next }));
  return (
    <section className="choices" aria-label="Gültige Antworten">
      <div className="column">
        {fields.map((text, i) => (
          <div key={i} className={`choice tile c3 ${text ? '' : 'blank'}`}>
            <Icon name="check" />
            <input
              name={`accepted-${i + 1}`}
              autoComplete="off"
              aria-label={i === 0 ? 'Richtige Antwort' : `Auch richtig ${i}`}
              placeholder={i === 0 ? 'Richtige Antwort…' : 'Auch richtig (optional)…'}
              maxLength={MAX_TYPED}
              value={text}
              onChange={(e) => set(fields.with(i, e.target.value))}
            />
          </div>
        ))}
      </div>
      {fields.length < 10 && fields.every((t) => t.trim()) && <button className="btn more-answers" onClick={() => set([...fields, ''])}><Icon name="plus" />Weitere Schreibweise</button>}
    </section>
  );
}

/** Zahlenfeld, das beim Tippen auch Zwischenstände wie "-" oder "" zulässt. */
function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  return (
    <label className="field">
      {label}
      <input
        type="number"
        name={label}
        autoComplete="off"
        step="any"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (Number.isFinite(e.target.valueAsNumber)) onChange(e.target.valueAsNumber);
        }}
        onBlur={() => setText(String(value))}
      />
    </label>
  );
}

function SliderEditor({ q, onChange }: Omit<FormProps, 'quizId'>) {
  const s = q.slider!;
  const wrong = scaleProblems(q);
  const set = (part: Partial<typeof s>) => onChange((old) => ({ ...old, slider: { ...old.slider!, ...part } }));
  return (
    <section className="slider-editor" aria-label="Skala">
      {s.max > s.min && <SliderStage slider={s} reveal={{ correct: s.correct, tolerance: s.tolerance, answers: [] }} />}
      <div className="settings">
        <NumberField label="Lösung" value={s.correct} onChange={(correct) => set({ correct })} />
        <NumberField label="Toleranz ±" value={s.tolerance} onChange={(tolerance) => set({ tolerance })} />
        <label className="field">Einheit<input name="unit" autoComplete="off" maxLength={20} value={s.unit} placeholder="z. B. km…" onChange={(e) => set({ unit: e.target.value })} /></label>
      </div>
      <div className="settings">
        <NumberField label="Minimum" value={s.min} onChange={(min) => set({ min })} />
        <NumberField label="Maximum" value={s.max} onChange={(max) => set({ max })} />
        <NumberField label="Schritt" value={s.step} onChange={(step) => set({ step })} />
      </div>
      <p className="error" role="status">{wrong.join(' · ')}</p>
    </section>
  );
}
