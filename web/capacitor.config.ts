import type { CapacitorConfig } from '@capacitor/cli';

// The Android app wraps the same web app the PC uses (built into dist/).
// It needs no server and no internet: all data is stored on the phone.
const config: CapacitorConfig = {
  // Android's permanent identity for this app. Changing it later makes
  // Android treat it as a different app (data would not carry over).
  appId: 'com.paymentledger.app',
  appName: 'Payment Ledger',
  webDir: 'dist',
  server: {
    // Served from a secure local origin so storage and crypto work fully.
    androidScheme: 'https',
  },
  android: {
    // The app never loads plain-http content.
    allowMixedContent: false,
  },
  plugins: {
    // The app draws behind the phone's status and navigation bars and pads
    // its content with the --safe-area-inset-* CSS variables.
    SystemBars: {
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
    },
  },
};

export default config;
