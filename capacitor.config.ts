import type { CapacitorConfig } from '@capacitor/cli';

// Wraps the built Vite PWA (dist/) as an Android app for student tablets and mentor phones.
// Set CAP_SERVER_URL=http://<your-pc-ip>:5173 to live-reload from `npm run dev` while developing.
// Supabase keys are baked in at build time: create .env.production with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY before `npm run cap:sync`.
const devServer = process.env.CAP_SERVER_URL;
// CAP_START_PATH=/enote?kiosk=1&pin=1234 builds a dedicated e-note taker app that opens straight into the notebook.
const startPath = process.env.CAP_START_PATH;

const config: CapacitorConfig = {
  appId: 'in.autoed.classroom',
  appName: 'AutoEd Classroom',
  webDir: 'dist',
  backgroundColor: '#0f2a4a',
  server: {
    ...(startPath ? { appStartPath: startPath } : {}),
    androidScheme: 'https', // keeps IndexedDB/localStorage origin stable across app updates
    ...(devServer ? { url: devServer, cleartext: devServer.startsWith('http://') } : {}),
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#0f2a4a',
  },
};

export default config;
