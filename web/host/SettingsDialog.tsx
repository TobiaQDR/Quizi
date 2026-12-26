import { useRef, useState, type FormEvent } from 'react';
import type { SearchSource, Settings } from '../../shared/types.ts';
import { smoothly } from '../common/motion.ts';
import { currentTheme, setTheme, type Theme } from '../common/theme.ts';
import { saveSource, useSettings } from './search.ts';
import { Dialog, Segmented, toast, toastError } from './widgets.tsx';

const SOURCES: Record<SearchSource, { title: string; name: string; signUp: string; steps: [string, string] }> = {
  pixabay: {
    title: 'Bildersuche',
    name: 'Pixabay',
    signUp: 'https://pixabay.com/accounts/register/?next=/api/docs/',
    steps: ['kostenlos registrieren oder anmelden', 'Auf der nächsten Seite unter „Parameters“ den Schlüssel neben „key“ kopieren'],
  },
  klipy: {
    title: 'GIF-Suche',
    name: 'KLIPY',
    signUp: 'https://partner.klipy.com/api-keys',
    steps: ['kostenlos registrieren oder anmelden', 'Bei „API Keys“ auf „Add Platform“ klicken und den Schlüssel kopieren'],
  },
};

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const settings = useSettings();
  const [theme, choose] = useState(currentTheme);
  const pick = (next: Theme) => {
    choose(next);
    smoothly(() => setTheme(next));
  };
  return (
    <Dialog title="Einstellungen" onClose={onClose}>
      <Segmented label="Design" value={theme} options={[['auto', 'Automatisch'], ['light', 'Hell'], ['dark', 'Dunkel']]} onChange={pick} />
      {settings ? (
        (Object.keys(SOURCES) as SearchSource[]).map((s) => <Source key={s} source={s} value={settings[s]} />)
      ) : (
        <span className="spinner" role="status" aria-label="Wird geladen" />
      )}
    </Dialog>
  );
}

function Source({ source, value }: { source: SearchSource; value: Settings[SearchSource] }) {
  const about = SOURCES[source];
  const [setup, setSetup] = useState(false);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const toggle = async () => {
    if (value.enabled) return saveSource(source, { enabled: false }).catch(toastError);
    if (value.key) return saveSource(source, { enabled: true }).catch(toastError);
    // Ohne Schlüssel geht es direkt zur Anmeldung.
    if (!setup) open(about.signUp, '_blank', 'noreferrer');
    setSetup(!setup);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await saveSource(source, { key: key.trim(), enabled: true });
      setSetup(false);
      setKey('');
      toast(`${about.title} ist an`);
    } catch (err) {
      setError((err as Error).message);
      input.current?.focus();
    }
    setBusy(false);
  };

  return (
    <section className="source-setting">
      <label className="switch">
        <span><strong>{about.title}</strong><small translate="no">{about.name}</small></span>
        <input type="checkbox" role="switch" checked={value.enabled || setup} onChange={() => void toggle()} />
      </label>
      {value.key && !setup && <button type="button" className="btn change-key" onClick={() => setSetup(true)}>Schlüssel ändern</button>}
      {setup && (
        <form onSubmit={submit}>
          <ol>
            <li><a href={about.signUp} target="_blank" rel="noreferrer">Bei <span translate="no">{about.name}</span> {about.steps[0]}</a></li>
            <li>{about.steps[1]}</li>
            <li>
              <label className="field">
                Hier einfügen
                <input ref={input} name={`${source}-key`} autoComplete="off" spellCheck={false} required autoFocus value={key} onChange={(e) => setKey(e.target.value)} aria-invalid={!!error} aria-describedby={error ? `${source}-error` : undefined} />
              </label>
            </li>
          </ol>
          {error && <p id={`${source}-error`} className="error" role="alert">{error}</p>}
          <div className="dialog-actions">
            {value.key && <button type="button" className="btn" onClick={() => setSetup(false)}>Abbrechen</button>}
            <button className="btn dark" disabled={busy}>{busy && <span className="spinner" />}Aktivieren</button>
          </div>
        </form>
      )}
    </section>
  );
}
