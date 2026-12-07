// 2026-09-20 — V2 #2 follow-up #4: deep-import plugin for
// lucide-react. See ./vite-plugins/lucideDeepImports.js for
// the rationale and edge-case handling.

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { visualizer } from 'rollup-plugin-visualizer'
import { lucideDeepImportsPlugin } from './vite-plugins/lucideDeepImports.js'
import { vendorChunk } from './vite-plugins/vendorChunk.js'

const shouldAnalyze = process.env.ANALYZE === '1'

export default defineConfig(({ command }) => ({
  plugins: [
    // lucideDeepImportsPlugin MUST run before @vitejs/plugin-react
    // so the rewritten imports land as plain ES module imports
    // (not JSX-rewritten JSX nodes).
    lucideDeepImportsPlugin(),
    react(),
    shouldAnalyze && visualizer({
      filename: 'dist/bundle-report.html',
      template: 'treemap',
      gzipSize: true,
      brotliSize: true,
      projectRoot: process.cwd(),
      title: 'vitejs-vite-tbbhdylu bundle analysis',
    }),
  ].filter(Boolean),
  build: {
    rollupOptions: {
      output: {
        // Only split vendor chunks in production. Dev mode
        // uses Vite's native ESM and the chunks would just
        // slow down HMR.
        manualChunks: command === 'build' ? vendorChunk : undefined,
      },
    },
  },
  optimizeDeps: {
    // 2026-09-20 — removed 'lucide-react' from this list.
    // The lucideDeepImportsPlugin rewrites every barrel
    // import to per-icon deep imports, so the barrel is
    // never actually requested. Pre-bundling it now would
    // be wasted work (and would actually be counter-
    // productive: Vite would pull the whole 4,538-icon
    // barrel into the dep cache, defeating the rewrite).
    include: [],
  }
}))
