import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// The full address the app will be published at, ending in a slash. Its path is where the files are served from.
const siteUrl = process.env.SITE_URL ?? 'http://localhost:4173/options-lab/'
const base = new URL(siteUrl).pathname

const contentPolicy = [
  "default-src 'self'",
  // Needed to compile WebAssembly. It does not allow eval of JavaScript.
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ')

function pageDetails(): Plugin {
  let building = false
  return {
    name: 'page-details',
    config: (_, { command }) => {
      building = command === 'build'
    },
    transformIndexHtml: (html) => ({
      html: html.replaceAll('%SITE_URL%', siteUrl).replace('%VERSION%', process.env.GITHUB_SHA ?? 'local'),
      // The dev server injects inline scripts, so the policy is for builds only.
      tags: building
        ? [
            {
              tag: 'meta',
              attrs: { 'http-equiv': 'Content-Security-Policy', content: contentPolicy },
              injectTo: 'head-prepend' as const,
            },
          ]
        : [],
    }),
  }
}

export default defineConfig({
  base,
  worker: { format: 'es' },
  build: { target: 'es2022' },
  plugins: [
    pageDetails(),
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'Options Lab',
        short_name: 'Options Lab',
        description: 'Simulate hedging, build option strategies and plot the volatility smile.',
        lang: 'en',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        background_color: '#121417',
        theme_color: '#1a1d22',
        categories: ['education', 'finance'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Everything the app needs offline. The share preview image is not.
        globPatterns: ['**/*.{js,css,html,wasm,woff2,svg}', 'icon-*.png', 'favicon-48.png'],
        cleanupOutdatedCaches: true,
        navigateFallback: 'index.html',
      },
    }),
  ],
})
