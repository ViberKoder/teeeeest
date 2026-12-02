import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  define: { global: 'globalThis' },
  resolve: { alias: [{ find: 'buffer', replacement: 'buffer/' }, { find: /^sdk\/db$/, replacement: fileURLToPath(new URL('./tests/shim/sdk-db.ts', import.meta.url)) }, { find: /^(\.{1,2}\/)+(lib\/)?(opkey|publisherkey)\.js$/, replacement: fileURLToPath(new URL('./tests/shim/keys.ts', import.meta.url)) }, { find: /^sdk$/, replacement: fileURLToPath(new URL('./tests/shim/sdk.ts', import.meta.url)) }] },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    // the wallet, the public explorer (hatch.tg) and the admin panel are three pages of one build
    // the game page (public/game/) loads the wallet as /game/bridge.js: a fixed name, so the plain HTML can reference it
    rollupOptions: {
      input: { main: 'index.html', explorer: 'explorer/index.html', admin: 'admin/index.html', bridge: 'src/bridge.tsx' },
      output: { entryFileNames: (c) => (c.name === 'bridge' ? 'game/bridge.js' : 'assets/[name]-[hash].js') },
    },
  },
  server: { host: true, port: 5180 },
  test: { globals: true, environment: 'node', testTimeout: 60_000 },
});
