import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, MemoryRouter } from 'react-router-dom';
import App from './App';
import { SERVER_MODE } from './server/config';
import { ServerGate } from './components/ServerGate';
import { instalaCursorClique } from './game/cursorClique';
import { instalaSemZoom } from './game/semZoom';
import './index.css';

// Luva fechada enquanto o botao esta apertado (T145): cursor nao aceita animacao, so troca de imagem.
instalaCursorClique();
// Sem zoom de pinca no Safari do iPhone (T146), que ignora a marca de viewport.
instalaSemZoom();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {import.meta.env.VITE_ROUTER === 'memory' ? (
      // Build de visualização (página hospedada sem servidor): rotas em memória.
      <MemoryRouter initialEntries={['/characters']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <App />
      </MemoryRouter>
    ) : (
      // `basename` acompanha o `base` do Vite: '/' no dev e na VPS, '/TI-QUEST/' na prévia do GitHub Pages.
      <BrowserRouter basename={import.meta.env.BASE_URL} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        {SERVER_MODE ? <ServerGate><App /></ServerGate> : <App />}
      </BrowserRouter>
    )}
  </StrictMode>,
);
