import { describe, expect, it } from 'vitest';
import { allowedImageUrl, mapKahoot, parseKahootId, plainText, smallerGif } from '../server/kahootImport.ts';
import { questionProblems } from '../shared/types.ts';

// Aufbau wie die echten Antworten von create.kahoot.it, Inhalte erfunden.
const ID = 'aa2ba975-05ee-4eb2-8d18-6d538dcb1911';
const noVideo = { id: '', startTime: 0, endTime: 0, service: 'youtube', fullUrl: '' };
const a = (answer: string, correct: boolean) => ({ answer, correct });
const base = { time: 20000, pointsMultiplier: 1, video: noVideo, media: [] };
const raw = {
  title: 'Test &amp; mehr',
  description: '<b>Hallo</b>',
  questions: [
    {
      ...base, type: 'quiz', question: '<b>Was</b> ist 5 &lt; 6?', pointsMultiplier: 2, image: `https://media.kahoot.it/${ID}_opt`,
      choices: [a('ja', true), a('nein', false), a('x', false), { answer: '', correct: false, image: { id: ID } }],
    },
    { ...base, type: 'quiz', question: 'TF', choices: [a('True', true), a('False', false)] },
    { ...base, type: 'multiple_select_quiz', question: 'Multi', choices: [a('1', true), a('2', true), a('3', false)] },
    { ...base, type: 'jumble', question: 'Sortiere', choices: [a('I', true), a('N', false), a('C', false), a('A', false)] },
    { ...base, type: 'slider', question: 'Wann?', choiceRange: { start: 1900, end: 1990, step: 1, correct: 1945, tolerance: 0.05 } },
    {
      ...base, type: 'quiz', question: 'Video', pointsMultiplier: 0, image: 'https://media.kahoot.it/x',
      video: { id: 'dQw4w9WgXcQ', startTime: 5, endTime: 12.5, service: 'youtube' }, choices: [a('1', true), a('2', false)],
    },
    { ...base, type: 'open_ended', question: 'Tippen', choices: [a('Dubai', true)] },
    { type: 'content', title: 'Folie', description: 'Text &amp; mehr' },
    { ...base, type: 'pin_it', question: 'Wo?', image: 'https://media.kahoot.it/x', imageMetadata: { width: 2000, height: 1000 }, choiceShapes: [{ type: 'ellipse', x: 1000, y: 500, radiusX: 200, radiusY: 100 }, { type: 'polygon', points: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 0, y: 1100 }] }] },
    { ...base, type: 'drop_pin', question: 'Wo wohnst du?' },
    { ...base, type: 'survey', question: 'Umfrage', choices: [a('1', true), a('2', true)] },
    { ...base, type: 'multiple_select_poll', question: 'Mehrere', choices: [a('1', true), a('2', true)] },
    { ...base, type: 'word_cloud', question: 'Wolke' },
  ],
};

it('erkennt GIPHY-Sticker und lädt sie als kleineres WebP', () => {
  const url = 'https://media2.giphy.com/media/abc/giphy.gif';
  const sticker = { type: 'giphy_sticker', id: 'abc', url, contentType: 'image/*' };
  const { questions } = mapKahoot({ title: 'T', questions: [{ ...base, type: 'quiz', question: 'Q', media: [sticker], choices: [a('1', true), a('2', false)] }] });
  expect(questions[0]!.imageUrl).toBe(url);
  expect(smallerGif(url)).toBe('https://media2.giphy.com/media/abc/giphy.webp');
  expect(smallerGif('https://media.kahoot.it/abc/giphy.gif')).toBe('https://media.kahoot.it/abc/giphy.gif');
});

describe('Kahoot-Import', () => {
  const m = mapKahoot(raw);
  const q = m.questions.map((x) => x.question);

  it('ordnet die Typen zu und nennt Übersprungenes', () => {
    expect(q.map((x) => x.type)).toEqual(['quiz', 'truefalse', 'multi', 'puzzle', 'slider', 'quiz', 'text', 'slide', 'pin', 'poll', 'poll', 'cloud']);
    expect(q.slice(9).map((x) => x.multiple)).toEqual([undefined, true, undefined]);
    expect(q.slice(9).flatMap((x) => x.choices.map((y) => y.correct))).toEqual([false, false, false, false]);
    expect([...q.slice(1, 8), ...q.slice(9)].flatMap(questionProblems)).toEqual([]);
    expect(m.notes).toEqual(['Frage 10 „Wo wohnst du?“: übersprungen (Pin ohne Lösung)']);
  });
  it('übernimmt Texte, Zeiten, Punkte, Bilder und Videos', () => {
    expect(m.title).toBe('Test & mehr');
    expect(q[0]).toMatchObject({ text: 'Was ist 5 < 6?', timeLimit: 20, points: 2 });
    expect(m.questions[0]!.imageUrl).toBe(`https://media.kahoot.it/${ID}_opt`);
    expect(m.questions[0]!.choiceImageUrls[3]).toBe(`https://media.kahoot.it/${ID}`);
    expect(q[5]).toMatchObject({ points: 0, media: { kind: 'youtube', videoId: 'dQw4w9WgXcQ', start: 5, end: 12.5 } });
    expect(m.questions[5]!.imageUrl).toBeUndefined();
  });
  it('Einfachauswahl mit mehreren richtigen Antworten bleibt Single Choice', () => {
    const one = { ...base, type: 'quiz', question: 'X', choices: [a('1', true), a('2', true), a('3', false)] };
    const { questions, notes } = mapKahoot({ title: 't', questions: [one] });
    expect(questions[0]!.question.type).toBe('quiz');
    expect(notes).toEqual([]);
  });
  it('übernimmt Texteingabe, Folie und Pin', () => {
    expect(q[6]!.accepted).toEqual(['Dubai']);
    expect(q[7]).toMatchObject({ text: 'Folie', body: 'Text & mehr' });
    expect(q[8]!.pin).toEqual([{ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }, { points: [{ x: 0, y: 0 }, { x: 0.1, y: 0 }, { x: 0, y: 1 }] }]);
    const crop = { origin: { x: 100, y: 0 }, target: { x: 500, y: 500 } };
    const cut = mapKahoot({ title: 't', questions: [{ ...raw.questions[8], imageMetadata: { width: 2000, height: 1000, crop } }] });
    expect(cut.questions[0]!.question.pin).toEqual([]);
    expect(cut.notes[0]).toContain('Bereich im Bild markieren');
  });
  it('rechnet die Toleranz um', () => {
    expect(q[4]!.slider).toEqual({ min: 1900, max: 1990, step: 1, correct: 1945, tolerance: 4.5, unit: '' });
  });
  it('findet die ID in Links', () => {
    for (const link of [ID, `https://create.kahoot.it/details/${ID}`, `https://create.kahoot.it/details/ein-titel/${ID}?x=1`, `https://create.kahoot.it/share/titel/${ID}`]) {
      expect(parseKahootId(link)).toBe(ID);
    }
    expect(() => parseKahootId('https://kahoot.it/123')).toThrow('Kahoot-ID');
  });
  it('lässt Bilder nur von erlaubten Hosts zu', () => {
    expect(allowedImageUrl('https://media.kahoot.it/x')).toBe(true);
    for (const bad of ['http://media.kahoot.it/x', 'https://kahoot.it.boese.de/', 'https://127.0.0.1/', 'https://media.kahoot.it:8443/', 'file:///c:/x']) {
      expect(allowedImageUrl(bad)).toBe(false);
    }
  });
  it('entfernt HTML, aber keine Kleiner-Zeichen', () => {
    expect(plainText('a <i>b</i><br/>c &#39;d&#x27; x<y und y>z', 100)).toBe("a b c 'd' x<y und y>z");
  });
});
