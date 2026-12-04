import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import Vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [Vue()],
  // Each editor is bundled into its own chunk, loaded when its tab opens.
  // Some editors are large (TinyMCE, CKEditor 5), so the chunks are by design.
  build: { chunkSizeWarningLimit: 2000 },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
