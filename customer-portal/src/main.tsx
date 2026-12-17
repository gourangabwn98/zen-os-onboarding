import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { PrefsProvider } from './i18n';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <BrowserRouter basename="/customer"><PrefsProvider><App /></PrefsProvider></BrowserRouter>,
);
