import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import { readFileSync } from 'fs';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const pkg = JSON.parse(readFileSync(path.resolve(__dirname, 'package.json'), 'utf8')) as { version: string };

  return {
    // GitHub Pages sirve este proyecto en:
    // https://minders-demo.github.io/MindersPay/
    // Por eso los assets deben publicarse bajo /MindersPay/ y no /Fintech/.
    base: mode === 'production' ? '/MindersPay/' : '/',
    plugins: [react(), tailwindcss()],
    define: {
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
      // app_version real del build (Amplitude y Braze). Por defecto conserva el
      // valor histórico de package.json ('0.0.0'); se puede fijar con
      // VITE_APP_VERSION=1.4.0 npm run build.
      __APP_VERSION__: JSON.stringify(env.VITE_APP_VERSION || pkg.version),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
