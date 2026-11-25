import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import { appConfig } from '../config/app';
import { App } from './App';
import './style.css';

document.title = appConfig.displayName;
const updateServiceWorker = registerSW({
  onNeedRefresh() {
    window.dispatchEvent(new Event('app-update-ready'));
  },
  onRegisterError(error) {
    console.error('Offline support could not start', error);
  },
});
window.addEventListener('app-apply-update', () => {
  void updateServiceWorker(true);
});
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter basename={appConfig.basePath}>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
