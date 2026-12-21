import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import AdminApp from './AdminApp.tsx';
import { RootErrorBoundary } from './components/RootErrorBoundary';
import './index.css';
import './admin.css';

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
  });
}

createRoot(document.getElementById('admin-root')!).render(
  <StrictMode>
    <RootErrorBoundary appName="لوحة التحكم">
      <AdminApp />
    </RootErrorBoundary>
  </StrictMode>
);
