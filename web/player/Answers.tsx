import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { MAX_TYPED, MAX_WORD, type AnswerValue, type Point, type QuestionView } from '../../shared/types.ts';
import { PinImage, placed, pointIn } from '../common/PinImage.tsx';
import { GripIcon, moved, Sortable } from '../common/Sortable.tsx';
import { formatNumber, Icon, Shape, SHAPE_NAMES } from '../common/ui.tsx';

interface Props {
  question: QuestionView;
  disabled: boolean;
  onAnswer: (value: AnswerValue) => void;
}

export function Answers(props: Props) {
  switch (props.question.type) {
    case 'puzzle':
      return <Puzzle {...props} />;
    case 'slider':
      return <SliderAnswer {...props} />;
    case 'text':
    case 'cloud':
      return <TextAnswer {...props} />;
    case 'pin':
      return <PinAnswer {...props} />;
    default:
      return <Tiles {...props} />;
  }
}

function Tiles({ question, disabled, onAnswer }: Props) {
  const multi = question.type === 'multi' || question.multiple;
  const [picked, setPicked] = useState<number[]>([]);
  const toggle = (i: number) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]));
  return (
    <>
      <div className={`tiles ${question.text ? '' : 'plain'}`}>
        {question.choices.map((c, i) => (
          <button
            key={i}
            className={`tile c${i} ${picked.includes(i) ? 'picked' : ''}`}
            disabled={disabled}
            aria-pressed={multi ? picked.includes(i) : undefined}
            aria-label={c.text || (c.image ? `Bild ${i + 1}` : SHAPE_NAMES[i])}
            onClick={() => (multi ? toggle(i) : onAnswer(i))}
          >
            <Shape index={i} />
            {c.image && <img src={c.image} alt="" />}
            {c.text && <span>{c.text}</span>}
            {multi && <span className="box"><Icon name="check" /></span>}
          </button>
        ))}
      </div>
      {multi && (
        <button className="btn dark send" disabled={disabled || picked.length === 0} onClick={() => onAnswer(picked)}>
          {picked.length === 0 ? (question.multiple ? 'Mehrere möglich' : 'Alle richtigen wählen') : 'Absenden'}
        </button>
      )}
    </>
  );
}

function Puzzle({ question, disabled, onAnswer }: Props) {
  const [order, setOrder] = useState(() => question.choices.map((_, i) => i));
  const label = (choice: number) => question.choices[choice]!.text || `Bild ${choice + 1}`;
  return (
    <>
      <div className="puzzle">
        <Sortable
          items={order}
          itemKey={(choice) => choice}
          itemLabel={label}
          disabled={disabled}
          onMove={(from, to) => setOrder((o) => moved(o, from, to))}
        >
          {(choice, pos, { pointer, grip }) => {
            const c = question.choices[choice]!;
            return (
              <div className={`tile c${choice}`} {...pointer} {...grip}>
                <b className="num">{pos + 1}</b>
                {c.image && <img src={c.image} alt={c.text ? '' : label(choice)} draggable={false} />}
                <span>{c.text || (c.image ? '' : label(choice))}</span>
                <GripIcon />
              </div>
            );
          }}
        </Sortable>
      </div>
      <button className="btn dark send" disabled={disabled} onClick={() => onAnswer(order)}>Absenden</button>
    </>
  );
}

function TextAnswer({ question, disabled, onAnswer }: Props) {
  const [text, setText] = useState('');
  const cloud = question.type === 'cloud';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) onAnswer(text.trim());
  };
  return (
    <form className="type-answer" onSubmit={submit}>
      <input
        name="answer"
        aria-label={cloud ? 'Dein Wort' : 'Deine Antwort'}
        placeholder={cloud ? 'Dein Wort…' : 'Deine Antwort…'}
        value={text}
        maxLength={cloud ? MAX_WORD : MAX_TYPED}
        disabled={disabled}
        autoFocus
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="send"
        onChange={(e) => setText(e.target.value)}
      />
      <button className="btn dark send" disabled={disabled || !text.trim()}>Absenden</button>
    </form>
  );
}

function PinAnswer({ question, disabled, onAnswer }: Props) {
  const [at, setAt] = useState<Point>();
  const media = question.media;
  const keys = (e: KeyboardEvent) => {
    const [dx, dy] = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key] ?? [];
    if (disabled || dx === undefined || dy === undefined) return;
    e.preventDefault();
    const within = (v: number) => Math.min(1, Math.max(0, v));
    setAt((p) => (p ? { x: within(p.x + dx), y: within(p.y + dy) } : { x: 0.5, y: 0.5 }));
  };
  return (
    <>
      <div className="pin-field">
        {media?.kind === 'image' && (
          <PinImage
            src={media.url}
            tabIndex={0}
            role="application"
            aria-label="Bild. Tippen oder Pfeiltasten setzen den Pin."
            onKeyDown={keys}
            onPointerDown={(e) => {
              if (disabled) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setAt(pointIn(e.currentTarget, e));
            }}
            onPointerMove={(e) => !disabled && e.buttons > 0 && setAt(pointIn(e.currentTarget, e))}
          >
            {at && <span className="pin-mark" style={placed(at)}><Icon name="pin" /></span>}
          </PinImage>
        )}
      </div>
      <button className="btn dark send" disabled={disabled || !at} onClick={() => at && onAnswer(at)}>{at ? 'Absenden' : 'Ins Bild tippen'}</button>
    </>
  );
}

function SliderAnswer({ question, disabled, onAnswer }: Props) {
  const s = question.slider!;
  const snap = (v: number) => {
    const steps = Math.round((v - s.min) / s.step);
    return Math.min(s.max, Math.max(s.min, Number((s.min + steps * s.step).toFixed(6))));
  };
  const [value, setValue] = useState(() => snap((s.min + s.max) / 2));
  return (
    <>
      <div className="slider">
        <output className="num">{formatNumber(value)}&nbsp;{s.unit}</output>
        <input
          type="range"
          name="value"
          aria-label="Dein Wert"
          aria-valuetext={`${formatNumber(value)} ${s.unit}`}
          min={s.min}
          max={s.max}
          step={s.step}
          value={value}
          disabled={disabled}
          onChange={(e) => setValue(Number(e.target.value))}
        />
        <div className="slider-row num">
          <span>{formatNumber(s.min)}</span>
          <button className="btn icon-only" aria-label="Weniger" disabled={disabled} onClick={() => setValue(snap(value - s.step))}>−</button>
          <button className="btn icon-only" aria-label="Mehr" disabled={disabled} onClick={() => setValue(snap(value + s.step))}>+</button>
          <span>{formatNumber(s.max)}</span>
        </div>
      </div>
      <button className="btn dark send" disabled={disabled} onClick={() => onAnswer(value)}>Absenden</button>
    </>
  );
}
