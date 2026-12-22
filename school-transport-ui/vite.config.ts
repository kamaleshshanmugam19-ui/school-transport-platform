import fs from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Support .env inside school-transport-ui OR the workspace root (../.env)
const resolvedEnvDir = fs.existsSync(path.resolve(import.meta.dirname, '.env'))
  ? '.'
  : '..';

// https://vite.dev/config/
export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  envDir: resolvedEnvDir,
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 1200,
    rolldownOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replaceAll('\\', '/');
          if (!normalized.includes('/node_modules/')) return null;

          if (normalized.includes('/node_modules/maplibre-gl/')) {
            return 'maplibre-gl';
          }
          if (
            normalized.includes('/node_modules/firebase/') ||
            normalized.includes('/node_modules/@firebase/')
          ) {
            return 'firebase-vendor';
          }
          if (normalized.includes('/node_modules/@ant-design/icons/')) {
            return 'antd-icons';
          }
          if (
            normalized.includes('/node_modules/antd/') ||
            normalized.includes('/node_modules/@ant-design/') ||
            normalized.includes('/node_modules/@rc-component/') ||
            normalized.includes('/node_modules/rc-')
          ) {
            return 'antd-vendor';
          }
          if (
            normalized.includes('/node_modules/react/') ||
            normalized.includes('/node_modules/react-dom/') ||
            normalized.includes('/node_modules/react-router') ||
            normalized.includes('/node_modules/scheduler/') ||
            normalized.includes('/node_modules/zustand/')
          ) {
            return 'react-vendor';
          }
          return null;
        },
      },
    },
  },
});
