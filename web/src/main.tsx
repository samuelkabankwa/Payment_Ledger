import React from 'react';
import ReactDOM from 'react-dom/client';
import AppShell from './ui/AppShell';
import '@fontsource-variable/inter';
import '@fontsource-variable/space-grotesk';
import './index.css';
import './ui/design.css';
import './ui/layout.css';
import { applyTheme } from './ui/prefs';
import { getDevice, requestPersistentStorage } from './data/device';
import { DeviceProvider } from './state/DeviceContext';

// All data lives on this device: ask the browser to keep it, and make sure
// this device has its identity before anything is saved.
void requestPersistentStorage();
void getDevice();
applyTheme();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <DeviceProvider>
      <AppShell />
    </DeviceProvider>
  </React.StrictMode>
);
