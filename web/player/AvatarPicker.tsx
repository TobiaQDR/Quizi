import { useId, useRef, useState } from 'react';
import { AVATARS, MAX_AVATAR_BYTES } from '../../shared/avatars.ts';
import { Avatar } from '../common/Avatar.tsx';
import { Icon } from '../common/ui.tsx';

const SIZE = 256;

/** Schneidet ein Quadrat aus der Bildmitte. Dabei fallen auch Ort und Kameradaten aus dem Foto weg. */
async function prepare(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Dieses Bild geht leider nicht.');
  });
  const edge = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - edge) / 2, (bitmap.height - edge) / 2, edge, edge, 0, 0, SIZE, SIZE);
  bitmap.close();
  for (const quality of [0.85, 0.6, 0.3]) {
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality));
    if (blob && blob.size <= MAX_AVATAR_BYTES) return blob;
  }
  throw new Error('Dieses Bild geht leider nicht.');
}

export function AvatarPicker({ value, onPick }: { value: string; onPick: (choice: string | Blob) => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const pick = async (choice: string | File) => {
    setBusy(true);
    setError('');
    try {
      await onPick(typeof choice === 'string' ? choice : await prepare(choice));
      dialog.current!.close();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };

  return (
    <div className="my-avatar">
      <button type="button" aria-label="Bild ändern" onClick={() => { setError(''); setOpen(true); dialog.current!.showModal(); }}>
        <Avatar key={value} value={value} />
        <span className="edit"><Icon name="edit" /></span>
      </button>
      <dialog ref={dialog} aria-labelledby={heading} onClose={() => setOpen(false)} onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}>
        <header>
          <h2 id={heading}>Dein Bild</h2>
          <button type="button" className="close" aria-label="Schließen" onClick={() => dialog.current!.close()}><Icon name="close" /></button>
        </header>
        {error && <p className="error" role="alert">{error}</p>}
        {open && (
          <div className="avatars" aria-busy={busy}>
            <label className="upload">
              {busy ? <span className="spinner" /> : <Icon name="camera" />}
              <input type="file" accept="image/*" aria-label="Eigenes Bild" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void pick(file); }} />
            </label>
            {Object.entries(AVATARS).map(([key, label]) => (
              <button key={key} type="button" aria-label={label} aria-pressed={key === value} disabled={busy} onClick={() => void pick(key)}><Avatar value={key} /></button>
            ))}
          </div>
        )}
      </dialog>
    </div>
  );
}
