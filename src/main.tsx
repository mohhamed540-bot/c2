// Global polyfill for OffscreenCanvas getBoundingClientRect to protect against library errors
if (typeof OffscreenCanvas !== 'undefined') {
  const proto = OffscreenCanvas.prototype as unknown as {
    width?: number;
    height?: number;
    getBoundingClientRect?: () => Record<string, unknown>;
  };
  if (!proto.getBoundingClientRect) {
    proto.getBoundingClientRect = function () {
      const w = this.width || 300;
      const h = this.height || 150;
      return {
        top: 0,
        left: 0,
        right: w,
        bottom: h,
        width: w,
        height: h,
        x: 0,
        y: 0,
        toJSON: () => ({})
      };
    };
  }
}

import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { RootErrorBoundary } from './components/RootErrorBoundary';
import './index.css';
import { hydrateDeltaCacheFromIndexedDb } from './utils/clientDeltaCache';
import { ensureInitialBootAppearance, readWindowBootAppearance } from './utils/initialBoot';

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    // Let lazyWithRetry retry transient chunk/network failures instead of force-reloading an active session.
    event.preventDefault();
  });
}

const renderApp = () => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <RootErrorBoundary appName="شات حسان برو">
        <App />
      </RootErrorBoundary>
    </StrictMode>,
  );
};

const hasInlineBootPayload = Boolean(readWindowBootAppearance()?.success);

hydrateDeltaCacheFromIndexedDb(hasInlineBootPayload ? 120 : 100)
  .catch(() => undefined)
  .then(() => {
    if (hasInlineBootPayload) {
      // Synchronous 0ms apply from server-injected #__chathassan_boot__
      return ensureInitialBootAppearance(0);
    }
    // Non-blocking fallback when HTML boot JSON is absent: cap wait so cold networks never stall on a blank screen
    let raceTimer: ReturnType<typeof setTimeout> | null = null;
    return Promise.race([
      ensureInitialBootAppearance(1500),
      new Promise<null>((resolve) => {
        raceTimer = setTimeout(() => resolve(null), 350);
      }),
    ]).finally(() => {
      if (raceTimer !== null) clearTimeout(raceTimer);
    });
  })
  .catch(() => undefined)
  .finally(renderApp);
