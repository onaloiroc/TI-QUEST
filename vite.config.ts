import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

declare const process: { env: Record<string, string | undefined> };

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // `vite --mode teste` (npm run dev:teste): modo de teste (9999 moedas, botões de raridade) sem variável de
  // ambiente, igual no Windows e no Linux.
  define: mode === 'teste' ? { 'import.meta.env.VITE_MODO_TESTE': JSON.stringify('1') } : {},
  server: { port: 3000 },
  build: {
    chunkSizeWarningLimit: 2000,
    // Visualização num único HTML: imagens embutidas no código.
    assetsInlineLimit: process.env.VITE_ROUTER === 'memory' ? 1_000_000 : 4096,
    // Visualização hospedada como um único HTML: sem chunks dinâmicos.
    rollupOptions: process.env.VITE_ROUTER === 'memory' ? { output: { inlineDynamicImports: true } } : {},
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    // A API (server/api) tem testes próprios, contra Postgres: `cd server/api && npm test`.
    exclude: ['**/node_modules/**', '**/dist/**', 'server/**'],
  },
}));
