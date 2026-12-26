import { useEffect, useState } from 'react';

// Die Zeichnungen sind groß und kommen deshalb erst nach der eigentlichen Seite.
let art: Record<string, string> | undefined;
let loading: Promise<void> | undefined;

function useArt() {
  const [, refresh] = useState(0);
  useEffect(() => {
    if (art) return;
    let active = true;
    loading ??= import('./avatarArt.json').then(
      (m) => void (art = m.default as Record<string, string>),
      () => void (loading = undefined),
    );
    void loading.then(() => active && refresh(1));
    return () => void (active = false);
  }, []);
  return art;
}

/** Spielerbild: Name aus shared/avatars.ts oder Adresse eines eigenen Bildes. Der Spielername steht immer daneben. */
export function Avatar({ value }: { value: string }) {
  const drawings = useArt();
  const own = /[/:]/.test(value);
  const body = drawings?.[value];
  const src = own ? value : body && `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 32 32">${body}</svg>`)}`;
  return <span className={`avatar ${own ? 'own' : ''}`}>{src && <img src={src} alt="" draggable={false} />}</span>;
}
