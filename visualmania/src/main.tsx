import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { WorkbenchSelection } from './visualizers/WorkbenchSelection';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';
import { useWorkbenchStore } from './store/useWorkbenchStore';
import { atlasLanguage, atlasTheme } from './atlasHost';

if (atlasLanguage || atlasTheme) {
  useWorkbenchStore.setState({
    ...(atlasLanguage && { locale: atlasLanguage === 'es' ? 'es' : 'en' }),
    ...(atlasTheme && { theme: atlasTheme }),
  });
}

if (atlasTheme) {
  window.addEventListener('message', (event) => {
    if (event.origin !== 'http://tauri.localhost' || event.source !== window.parent) return;
    if (event.data?.type !== 'atlas-theme') return;
    const theme = event.data.theme;
    if (theme === 'dark' || theme === 'light') useWorkbenchStore.setState({ theme });
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <WorkbenchSelection><App /></WorkbenchSelection>
    </ErrorBoundary>
  </React.StrictMode>
);

if (!atlasLanguage && !atlasTheme && import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
