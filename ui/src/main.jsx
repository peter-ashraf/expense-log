import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import './redesign-themes.css';
import App from './App.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { MotionConfigProvider } from './lib/motionConfig.jsx';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary title="App display error">
      <MotionConfigProvider>
        <App />
      </MotionConfigProvider>
    </ErrorBoundary>
  </React.StrictMode>
);
