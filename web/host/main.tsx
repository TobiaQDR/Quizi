import '@fontsource-variable/bricolage-grotesque';
import '../common/base.css';
import './style.css';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { ConnectionState, HostState, Quiz, QuizSummary } from '../../shared/types.ts';
import { startTheme } from '../common/theme.ts';
import { smoothly } from '../common/motion.ts';
import { api, socket, unsaved } from './api.ts';
import { Editor } from './Editor.tsx';
import { Library } from './Library.tsx';
import { Play } from './Play.tsx';
import { Overlays } from './widgets.tsx';

const editor = (hash: string) => hash.match(/^#\/edit\/([\w-]+)(?:\/(\d+))?/) ?? [];

interface Route { hash: string; quiz?: Quiz; quizzes?: QuizSummary[] }

/** Lädt erst die Daten der nächsten Seite und gleitet dann in einem Zug hinüber. */
function useRoute() {
  const [route, setRoute] = useState<Route>({ hash: location.hash });
  useEffect(() => {
    const update = async () => {
      const { hash } = location;
      const next: Route = { hash };
      await unsaved.save();
      const id = editor(hash)[1];
      try {
        if (id) next.quiz = await api.get(id);
        else if (hash !== '#/play') next.quizzes = await api.list();
      } catch {
        // Die Seite lädt selbst noch einmal und zeigt dann den Fehler.
      }
      if (location.hash === hash) smoothly(() => setRoute(next), true, id ? 'forward' : hash === '#/play' ? 'none' : 'back');
    };
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, []);
  return route;
}

const screenOf = (g: HostState | null) => g && `${g.gameId} ${g.phase} ${g.questionIndex}`;

function App() {
  const { hash, quiz, quizzes } = useRoute();
  const [game, setGame] = useState<HostState | null>(null);
  const [connection, setConnection] = useState<ConnectionState>();
  const [online, setOnline] = useState(true);

  useEffect(() => {
    let screen: string | null = null;
    let link = '';
    const playing = () => location.hash === '#/play';
    socket.on('state', (g) => {
      const changed = screenOf(g) !== screen;
      screen = screenOf(g);
      smoothly(() => setGame(g), changed && playing());
    });
    socket.on('connection', (c) => {
      const next = [c.tunnel.status, c.tunnel.url, c.lan.url].join();
      const changed = next !== link;
      link = next;
      smoothly(() => setConnection(c), changed && playing());
    });
    socket.on('connect', () => setOnline(true));
    socket.on('disconnect', () => setOnline(false));
    // Erst jetzt verbinden, sonst ginge die erste Statusmeldung verloren.
    socket.connect();
    // Damit sich das Programm mit dem letzten Fenster beendet.
    addEventListener('pagehide', () => navigator.sendBeacon('/api/window-closed'));
    return () => void socket.removeAllListeners().disconnect();
  }, []);

  const [, editId, question] = editor(hash);
  const heading = hash === '#/play' ? game?.quizTitle : editId ? quiz?.title : undefined;
  useEffect(() => {
    document.title = heading ? `${heading} – Quizi` : 'Quizi';
  }, [heading]);
  let view;
  if (hash === '#/play' && game) view = <Play game={game} connection={connection} />;
  else if (editId) view = <Editor key={editId} id={editId} initial={quiz} start={Number(question ?? 1) - 1} game={game} />;
  else view = <Library initial={quizzes} game={game} />;

  return (
    <>
      {!online && <div className="banner" role="alert">Quizi ist beendet. Bitte öffne es noch einmal.</div>}
      {view}
      <Overlays />
    </>
  );
}

startTheme();
createRoot(document.getElementById('root')!).render(<App />);
