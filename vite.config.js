import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{js,jsx}'],
    coverage: {
      provider: 'v8',
      include: [
        'src/features/templates/shared/blocks.js',
        'src/features/editor/lib/specFields.js',
        'src/features/editor/lib/caption.js',
        'src/features/posts/lib/limits.js',
        'src/features/posts/lib/schedule.js',
        'src/features/posts/lib/scheduleCalendar.js',
        'src/features/posts/lib/promote.js',
        'src/features/posts/lib/igFeed.js',
      ],
    },
  },
  build: {
    rollupOptions: {
      output: {
        // vendor libraries in their own long-cached chunks (app updates don't re-download them)
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react'
          if (id.includes('@supabase')) return 'supabase'
          if (id.includes('lucide-react')) return 'icons'
          if (id.includes('@sentry')) return 'sentry'
        },
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'N Mobile – Postime për Instagram',
        short_name: 'N Mobile',
        description: 'Krijo postime për Instagram nga fotot e telefonave në pak sekonda.',
        lang: 'sq',
        theme_color: '#141416',
        background_color: '#141416',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // the AI background-removal runtime (onnxruntime) and the Sentry chunk (both lazy-loaded) are not precached
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,woff,woff2}'], globIgnores: ['**/ort*', '**/*.wasm', '**/sentry*'] },
    }),
  ],
})
