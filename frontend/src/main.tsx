import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { ToastProvider } from './components/Toast';
import { WorkspaceProvider } from './components/Workspace';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WorkspaceProvider>
      <ToastProvider><App /></ToastProvider>
    </WorkspaceProvider>
  </StrictMode>,
);
