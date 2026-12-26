import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { FoundImage, SearchSource } from '../../shared/types.ts';
import { Icon } from '../common/ui.tsx';
import { search } from './search.ts';
import { Dialog, toastError } from './widgets.tsx';

const SOURCES = {
  pixabay: { title: 'Bilder', placeholder: 'Bilder suchen…', name: 'Pixabay', link: 'https://pixabay.com/' },
  // Diesen Platzhalter schreibt KLIPY wörtlich vor.
  klipy: { title: 'GIFs', placeholder: 'Search KLIPY', name: 'KLIPY', link: 'https://klipy.com/' },
};

export function SearchDialog({ source, wide = false, onPick, onClose }: {
  source: SearchSource;
  /** Nur Querformat, für Hintergründe */
  wide?: boolean;
  onPick: (image: FoundImage, query: string) => Promise<void> | void;
  onClose: () => void;
}) {
  const about = SOURCES[source];
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<FoundImage[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [picking, setPicking] = useState<string>();
  const page = useRef(1);
  /** Die Suche, zu der die gezeigten Treffer gehören */
  const shown = useRef('');
  const run = useRef(0);
  const results = useRef<HTMLDivElement>(null);

  const load = async (q: string, p: number) => {
    const id = ++run.current;
    setBusy(true);
    setError('');
    try {
      const found = await search(source, q, p, wide);
      if (id !== run.current) return;
      page.current = p;
      shown.current = q;
      setItems((old) => (p === 1 ? found.items : [...old, ...found.items]));
      setMore(found.more);
      if (p === 1) results.current?.scrollTo(0, 0);
    } catch (e) {
      if (id === run.current) setError((e as Error).message);
    }
    if (id === run.current) setBusy(false);
  };
  useEffect(() => {
    void load('', 1);
    return () => void run.current++;
  }, []);

  const pick = async (image: FoundImage) => {
    setPicking(image.id);
    try {
      await onPick(image, shown.current);
      results.current?.closest('dialog')?.close();
    } catch (e) {
      toastError(e);
    }
    setPicking(undefined);
  };

  return (
    <Dialog title={about.title} wide onClose={onClose}>
      <form
        className="search"
        role="search"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void load(query.trim(), 1);
        }}
      >
        <input type="search" name="search" aria-label={`${about.title} suchen`} placeholder={about.placeholder} autoComplete="off" maxLength={100} autoFocus value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className="btn dark"><Icon name="search" />Suchen</button>
      </form>
      <div ref={results} className="results" aria-busy={busy}>
        {items.map((image, i) => (
          <button
            key={`${image.id}-${i}`}
            type="button"
            className="result"
            style={{ flexGrow: image.width / image.height, flexBasis: `${(150 * image.width) / image.height}px` }}
            title={image.title}
            aria-label={image.title}
            disabled={!!picking}
            onClick={() => void pick(image)}
          >
            <img src={image.preview} alt="" width={image.width} height={image.height} loading="lazy" />
            {picking === image.id && <span className="spinner" role="status" aria-label="Wird übernommen" />}
          </button>
        ))}
        <span className="filler" />
        <p className="results-state" role="status">
          {busy ? <span className="spinner" aria-label="Wird gesucht" /> : error ? <span className="error">{error}</span> : items.length === 0 ? 'Nichts gefunden' : ''}
        </p>
        {more && !busy && !error && <button type="button" className="btn more-results" onClick={() => void load(shown.current, page.current + 1)}>Mehr</button>}
      </div>
      <p className="source">
        <a href={about.link} target="_blank" rel="noreferrer">{source === 'pixabay' ? 'Bilder von' : 'Powered by'} <span translate="no">{about.name}</span></a>
      </p>
    </Dialog>
  );
}
