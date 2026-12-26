import '@fontsource-variable/bricolage-grotesque';
import '../common/base.css';
import './style.css';
import { createRoot } from 'react-dom/client';
import { startTheme } from '../common/theme.ts';
import { App } from './App.tsx';

startTheme();
createRoot(document.getElementById('root')!).render(<App />);