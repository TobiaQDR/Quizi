import { useEffect, useRef, useState, type FormEvent } from 'react';
import { questionCount, type HostState, type QuizSummary } from '../../shared/types.ts';
import { Logo } from '../common/Logo.tsx';
import { useGlidingList } from '../common/motion.ts';
import { Icon, Shape } from '../common/ui.tsx';
import { api, mediaUrl } from './api.ts';
import { SettingsDialog } from './SettingsDialog.tsx';
import { startGame } from './startGame.ts';
import { ask, Dialog, Menu, MenuItem, toast, toastError } from './widgets.tsx';

const date = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
/** Im App-Fenster statt im Browser geöffnet */
const IN_APP = location.search === '?app';
/** Feste Farbe je Quiz, damit man es wiedererkennt. */
const colorOf = (id: string) => parseInt(id.slice(0, 2), 16) % 4;

export function Library({ initial, game }: { initial?: QuizSummary[]; game: HostState | null }) {
  const [quizzes, setQuizzes] = useState(initial);
  const list = useRef<HTMLUListElement>(null);
  useGlidingList(list, quizzes?.map((q) => q.id).join() ?? '');
  const [kahoot, setKahoot] = useState(false);
  const [settings, setSettings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dropping, setDropping] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const run = async (job?: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await job?.();
    } catch (e) {
      toastError(e);
    }
    await api.list().then(setQuizzes, toastError);
    setBusy(false);
  };
  useEffect(() => {
    void run();
    // Doppelklick auf eine .quiz-Datei, siehe server/index.ts
    const { hash } = location;
    if (hash !== '#/importiert' && hash !== '#/import-fehler') return;
    history.replaceState(null, '', '#/');
    // Beim Programmstart sind die Meldungen erst nach diesem Durchlauf bereit.
    setTimeout(() => (hash === '#/importiert' ? toast('Quiz importiert') : toastError('Das ist keine gültige Quiz-Datei.')));
  }, []);

  const create = () => run(async () => void (location.hash = `#/edit/${(await api.create()).id}`));
  const importFiles = (files: File[]) =>
    run(async () => {
      for (const file of files) await api.importFile(file);
      toast(files.length === 1 ? 'Quiz importiert' : `${files.length} Quizze importiert`);
    });
  const importMenu = (
    <Menu label="Importieren" text="Importieren" icon="download">
      <MenuItem icon="folder" onClick={() => fileInput.current!.click()}>Quiz-Datei</MenuItem>
      <MenuItem icon="globe" onClick={() => setKahoot(true)}>Kahoot-Link</MenuItem>
    </Menu>
  );

  return (
    <div
      className={`library ${dropping ? 'dropping' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropping(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDropping(false);
        if (e.dataTransfer.files.length) void importFiles([...e.dataTransfer.files]);
      }}
    >
      <header className="top">
        <h1 className="logo"><Logo size={42} /></h1>
        {importMenu}
        <button className="btn primary" disabled={busy} onClick={create}><Icon name="plus" />Neues Quiz</button>
        <Menu label="Mehr" className="plain">
          <MenuItem icon="settings" onClick={() => setSettings(true)}>Einstellungen</MenuItem>
          {IN_APP && <MenuItem icon="globe" onClick={() => void api.openBrowser().catch(toastError)}>Im Browser öffnen</MenuItem>}
          <MenuItem icon="folder" onClick={() => void api.openFolder().catch(toastError)}>Speicherordner öffnen</MenuItem>
        </Menu>
        <input
          ref={fileInput}
          type="file"
          accept=".quiz,.zip"
          multiple
          hidden
          aria-label="Quiz-Datei wählen"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            void importFiles(files);
          }}
        />
      </header>

      <main>
        {game && (
          <a className="running block b1" href="#/play">
            <strong>{game.quizTitle || 'Ohne Titel'} läuft</strong>
            <span className="btn">Zum Spiel</span>
          </a>
        )}

        {quizzes?.length === 0 && (
          <div className="empty">
            <div className="empty-shapes" aria-hidden="true">{[0, 1, 2, 3].map((i) => <span key={i} className={`tile c${i}`}><Shape index={i} /></span>)}</div>
            <h2>Dein erstes Quiz</h2>
            <button className="btn primary big" disabled={busy} onClick={create}><Icon name="plus" />Neues Quiz</button>
          </div>
        )}

        <ul ref={list} className="quizzes">
          {quizzes?.map((q) => (
            <li key={q.id}>
              <a className={`cover block b${colorOf(q.id)}`} href={`#/edit/${q.id}`} tabIndex={-1} aria-hidden="true">
                {q.cover ? <img src={mediaUrl(q.id, q.cover)} alt="" loading="lazy" width={320} height={180} /> : <Shape index={colorOf(q.id)} />}
              </a>
              <div className="info">
                <h2><a href={`#/edit/${q.id}`}>{q.title || 'Ohne Titel'}</a></h2>
                <p className="num">{q.questionCount}&nbsp;{q.questionCount === 1 ? 'Frage' : 'Fragen'} · {date.format(q.modifiedAt)}</p>
              </div>
              <div className="actions">
                {q.problemCount > 0 ? (
                  <a className="btn" href={`#/edit/${q.id}`}>Fertigstellen</a>
                ) : (
                  <button className="btn primary" onClick={() => void startGame(q.id, game)}><Icon name="play" />Spielen</button>
                )}
                <Menu label={`Mehr zu ${q.title || 'Ohne Titel'}`} className="plain">
                  <MenuItem icon="copy" onClick={() => void run(() => api.duplicate(q.id))}>Duplizieren</MenuItem>
                  <MenuItem icon="upload" href={`/api/quizzes/${q.id}/export`}>Exportieren</MenuItem>
                  <MenuItem
                    icon="trash"
                    danger
                    onClick={async () => {
                      if (await ask(`„${q.title || 'Ohne Titel'}“ löschen?`, 'Löschen', true)) void run(() => api.remove(q.id));
                    }}
                  >
                    Löschen
                  </MenuItem>
                </Menu>
              </div>
            </li>
          ))}
        </ul>
      </main>

      {settings && <SettingsDialog onClose={() => setSettings(false)} />}
      {kahoot && (
        <KahootDialog
          onClose={() => {
            setKahoot(false);
            void run();
          }}
        />
      )}
    </div>
  );
}

interface ImportedProps { id: string; count: number; notes: string[]; onClose: () => void }

const Imported = ({ id, count, notes, onClose }: ImportedProps) => (
  <Dialog title={count === 1 ? '1 Frage übernommen' : `${count} Fragen übernommen`} onClose={onClose}>
    <ul className="notes">{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
    <a className="btn dark big" href={`#/edit/${id}`}>Quiz öffnen</a>
  </Dialog>
);

function KahootDialog({ onClose }: { onClose: () => void }) {
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const [done, setDone] = useState<Omit<ImportedProps, 'onClose'>>();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { quiz, notes } = await api.importKahoot(link);
      if (notes.length === 0) location.hash = `#/edit/${quiz.id}`;
      else setDone({ id: quiz.id, count: questionCount(quiz), notes });
    } catch (err) {
      setError((err as Error).message);
      input.current?.focus();
    }
    setBusy(false);
  };
  if (done) return <Imported {...done} onClose={onClose} />;
  return (
    <Dialog title="Kahoot importieren" onClose={onClose}>
      <form onSubmit={submit}>
        <label className="field">
          Link (Kahoot muss öffentlich sein)
          <input
            ref={input}
            type="text"
            inputMode="url"
            name="kahoot-link"
            autoComplete="off"
            spellCheck={false}
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://create.kahoot.it/details/…"
            required
            autoFocus
            aria-invalid={!!error}
            aria-describedby={error ? 'kahoot-error' : undefined}
          />
        </label>
        {error && <p id="kahoot-error" className="error" role="alert">{error}</p>}
        <button className="btn dark big" disabled={busy}>{busy && <span className="spinner" />}Importieren</button>
      </form>
    </Dialog>
  );
}
