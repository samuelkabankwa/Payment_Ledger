import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { getDevice, requestPersistentStorage } from './data/device';
import { DeviceProvider } from './state/DeviceContext';

// All data lives on this device: ask the browser to keep it, and make sure
// this device has its identity before anything is saved.
void requestPersistentStorage();
void getDevice();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <DeviceProvider>
      <App />
    </DeviceProvider>
  </React.StrictMode>
);
