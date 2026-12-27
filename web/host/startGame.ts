import { recapSize, type DisplayMode, type HostState, type RecapSize } from '../../shared/types.ts';
import { socket } from './api.ts';
import { ask, toastError } from './widgets.tsx';

const MODE_KEY = 'display-mode';
export const rememberMode = (mode: DisplayMode) => localStorage.setItem(MODE_KEY, mode);
const RECAP_KEY = 'recap-size';
export const rememberRecap = (recap: RecapSize) => localStorage.setItem(RECAP_KEY, recap);

/** Öffnet sofort die Lobby. Anzeige auf den Handys und Statistik lassen sich dort umstellen. */
export async function startGame(quizId: string, running: HostState | null) {
  if (running && running.phase !== 'podium') {
    if (!(await ask('Laufendes Spiel beenden?', 'Beenden', true))) return;
    socket.emit('action', { type: 'end' });
  }
  const mode: DisplayMode = localStorage.getItem(MODE_KEY) === 'full' ? 'full' : 'classic';
  socket.emit('create', { quizId, mode, recap: recapSize(localStorage.getItem(RECAP_KEY)) }, (r) => {
    if (r.ok) location.hash = '#/play';
    else toastError(r.error);
  });
}
