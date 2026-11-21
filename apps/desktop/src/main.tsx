import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import './android.css';

if (/Android/i.test(navigator.userAgent)) document.documentElement.classList.add('android');

createRoot(document.getElementById('root')!).render(
  <React.StrictMode><App /></React.StrictMode>,
);
