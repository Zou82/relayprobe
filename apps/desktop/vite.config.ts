import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import legacy from '@vitejs/plugin-legacy';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const root = fileURLToPath(new URL('.', import.meta.url));
  const env = loadEnv(mode, root, 'VITE_');
  const isAndroid = process.env.TAURI_ENV_TARGET_TRIPLE?.endsWith('-android') ?? false;
  return {
    root,
    plugins: [
      react(),
      ...(isAndroid ? [legacy({
        modernTargets: 'chrome 69',
        modernPolyfills: true,
        renderLegacyChunks: false,
      })] : []),
    ],
    clearScreen: false,
    server: { strictPort: true, watch: { ignored: ['**/src-tauri/target/**', '**/src-tauri/gen/**'] } },
    define: { __FIXTURE__: JSON.stringify(env['VITE_FIXTURE'] === 'true') },
    resolve: { conditions: ['development', 'browser'] },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      ...(isAndroid ? { cssTarget: 'chrome69' } : {}),
    },
  };
});
