import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { defineConfig } from 'vite'

/** « static » : site publié sans serveur. Le moteur de démonstration est alors inclus dans la page. */
export default defineConfig(({ mode }) => {
  const site = mode === 'static'
  return {
    root: 'web',
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve('web/src'), '@shared': path.resolve('shared'),
        ...(site ? { 'node:events': path.resolve('web/src/shims/events.ts'), 'node:crypto': path.resolve('web/src/shims/crypto.ts') } : {}),
      },
    },
    define: site ? { 'import.meta.env.VITE_STATIC': '"1"', 'process.env.APP_NAMESPACE': '""', 'process.env.IMAGE_V1': '""', 'process.env.IMAGE_V2': '""' } : {},
    build: { outDir: site ? '../dist/static' : '../dist/web', emptyOutDir: true, chunkSizeWarningLimit: 1200 },
    server: { port: 5173, host: '127.0.0.1', proxy: { '/api': 'http://127.0.0.1:4000' } },
  }
})
