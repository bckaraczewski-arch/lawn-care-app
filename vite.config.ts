import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// APP_NAME is a working title until the product is named.
const APP_NAME = 'Lawn Care App'

// BASE_PATH lets the same build run at a sub-path, e.g. /lawn-care-app/ on GitHub Pages.
const base = process.env.BASE_PATH ?? '/'

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: APP_NAME,
        short_name: 'Lawn Care',
        description: 'Create jobs, track crews, and keep clients in the loop.',
        theme_color: '#000000',
        background_color: '#000000',
        display: 'standalone',
        start_url: base,
        scope: base,
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App shell is cached so the app opens with no signal.
        navigateFallback: `${base}index.html`,
        // The real app lives in app/ under the demo and has its own offline copy.
        navigateFallbackDenylist: process.env.VITE_DEMO_MODE === 'true' ? [new RegExp(`^${base}app(/|$)`)] : [],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // The stops map is large and needs the internet anyway, so it is fetched only when shown.
        globIgnores: ['**/MapCanvas-*'],
      },
    }),
  ],
})
