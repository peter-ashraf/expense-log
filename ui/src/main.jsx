import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import './redesign-themes.css';
import App from './App.jsx';
import { MotionConfigProvider } from './lib/motionConfig.jsx';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <MotionConfigProvider>
      <App />
    </MotionConfigProvider>
  </React.StrictMode>
);
