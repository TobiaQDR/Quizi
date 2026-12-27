import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { reducedMotion } from '../common/motion.ts';
import { Icon, type IconName } from '../common/ui.tsx';

/** So lange blendet ein Dialog aus, siehe style.css. */
const afterClosing = (done: () => void) => setTimeout(done, reducedMotion() ? 0 : 250);

export function IconButton({ icon, label, onClick, className = '', disabled, pressed }: {
  icon: IconName;
  label: string;
  onClick: () => void;
  className?: string;
  disabled?: boolean;
  pressed?: boolean;
}) {
  return (
    <button type="button" className={`btn icon-only ${className}`} aria-label={label} title={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      <Icon name={icon} />
    </button>
  );
}

/** Aufklappmenü. Schließt sich bei Auswahl, Escape und Klick daneben. */
export function Menu({ label, icon = 'more', text, className = '', two, children }: {
  label: string;
  icon?: IconName;
  text?: string;
  /** Zwei Spalten für lange Listen */
  two?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const place = (menu: HTMLElement) => {
    const r = button.current!.getBoundingClientRect();
    const above = r.top > innerHeight / 2;
    Object.assign(menu.style, {
      top: above ? 'auto' : `${r.bottom + 6}px`,
      bottom: above ? `${innerHeight - r.top + 6}px` : 'auto',
      maxHeight: `${(above ? r.top : innerHeight - r.bottom) - 14}px`,
      left: r.left < innerWidth / 2 ? `${r.left}px` : 'auto',
      right: r.left < innerWidth / 2 ? 'auto' : `${innerWidth - r.right}px`,
      transformOrigin: `${above ? 'bottom' : 'top'} ${r.left < innerWidth / 2 ? 'left' : 'right'}`,
    });
  };
  return (
    <>
      <button ref={button} type="button" popoverTarget={id} className={`btn ${text ? '' : 'icon-only'} ${className}`} aria-label={label} title={text ? undefined : label}>
        <Icon name={icon} />
        {text && <span className="btn-text">{text}</span>}
      </button>
      <div
        id={id}
        popover="auto"
        className={`menu ${two ? 'two' : ''}`}
        role="group"
        aria-label={label}
        onBeforeToggle={(e) => e.newState === 'open' && place(e.currentTarget)}
        onClick={(e) => e.currentTarget.hidePopover()}
      >
        {children}
      </div>
    </>
  );
}

export function MenuItem({ icon, children, onClick, href, danger, disabled }: {
  icon: IconName;
  children: ReactNode;
  onClick?: () => void;
  href?: string;
  danger?: boolean;
  disabled?: boolean;
}) {
  const className = `menu-item ${danger ? 'danger' : ''}`;
  return href ? (
    <a className={className} href={href} download><Icon name={icon} />{children}</a>
  ) : (
    <button type="button" className={className} disabled={disabled} onClick={onClick}><Icon name={icon} />{children}</button>
  );
}

export function Segmented<T extends string | number>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="field">
      <legend>{label}</legend>
      <div className="segmented" style={{ '--count': options.length, '--at': options.findIndex(([v]) => v === value) } as CSSProperties}>
        {options.map(([v, text]) => (
          <label key={v}>
            <input type="radio" name={name} checked={v === value} onChange={() => onChange(v)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => ref.current!.showModal(), []);
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      aria-labelledby={heading}
      onClose={() => afterClosing(onClose)}
      onMouseDown={(e) => e.target === e.currentTarget && e.currentTarget.close()}
    >
      <div className="dialog-body">
        <header>
          <h2 id={heading}>{title}</h2>
          <IconButton icon="close" label="Schließen" className="plain" onClick={() => ref.current!.close()} />
        </header>
        {children}
      </div>
    </dialog>
  );
}

// ---------- Rückfragen und Meldungen, von überall aufrufbar ----------

interface Question { title: string; action: string; danger?: boolean; done: (ok: boolean) => void }
interface Message { id: number; text: string; error?: boolean; undo?: () => void }
let showQuestion: (q: Question) => void = () => {};
let showMessage: (m: Omit<Message, 'id'>) => void = () => {};

export const ask = (title: string, action: string, danger = false) =>
  new Promise<boolean>((done) => showQuestion({ title, action, danger, done }));
export const toast = (text: string, undo?: () => void) => showMessage({ text, undo });
export const toastError = (e: unknown) => showMessage({ text: e instanceof Error ? e.message : String(e), error: true });

export function Overlays() {
  const [question, setQuestion] = useState<Question>();
  const [message, setMessage] = useState<Message>();
  const dialog = useRef<HTMLDialogElement>(null);
  const toastBox = useRef<HTMLDivElement>(null);
  const answer = useRef(false);
  const counter = useRef(0);

  useEffect(() => {
    showQuestion = (q) => {
      answer.current = false;
      setQuestion(q);
    };
    showMessage = (m) => setMessage({ ...m, id: ++counter.current });
  }, []);
  useEffect(() => {
    if (question) dialog.current!.showModal();
  }, [question]);
  useEffect(() => {
    if (!message) return;
    // Oberste Ebene, damit Meldungen auch über Dialogen erscheinen.
    toastBox.current!.hidePopover();
    toastBox.current!.showPopover();
    const timer = setTimeout(() => toastBox.current?.hidePopover(), message.undo || message.error ? 8000 : 3500);
    return () => clearTimeout(timer);
  }, [message]);

  return (
    <>
      {question && (
        <dialog
          ref={dialog}
          role="alertdialog"
          aria-labelledby="ask-title"
          onClose={() => {
            question.done(answer.current);
            afterClosing(() => setQuestion((now) => (now === question ? undefined : now)));
          }}
        >
          <form method="dialog" className="dialog-body">
            <h2 id="ask-title">{question.title}</h2>
            <div className="dialog-actions">
              <button className="btn" autoFocus>Abbrechen</button>
              <button className={`btn ${question.danger ? 'danger' : 'dark'}`} onClick={() => (answer.current = true)}>{question.action}</button>
            </div>
          </form>
        </dialog>
      )}
      <div ref={toastBox} popover="manual" className="toast" role="status" hidden={!message}>
        {message && (
          <div className={message.error ? 'error' : ''}>
            <span>{message.text}</span>
            {message.undo && (
              <button
                className="btn plain"
                onClick={() => {
                  message.undo!();
                  toastBox.current!.hidePopover();
                }}
              >
                Rückgängig
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}
