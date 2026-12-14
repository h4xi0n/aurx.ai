import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@aurx/react/tokens.css';
import '@aurx/react/styles.css';
import './styles/landing.css';
import './styles/workspace.css';
import { App } from './App.js';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
