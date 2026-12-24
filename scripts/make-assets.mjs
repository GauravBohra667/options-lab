// Draws the icons and share preview image, using installed Chrome. The preview
// shows real simulated paths taken from the app, so start `npm run preview` first.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const path = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url))
const icon = readFileSync(path('public/icon.svg'), 'utf8')
const terminal = readFileSync(path('node_modules/@fontsource/vt323/files/vt323-latin-400-normal.woff2')).toString('base64')
const font = readFileSync(path('node_modules/@fontsource-variable/source-sans-3/files/source-sans-3-latin-wght-normal.woff2')).toString('base64')

const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' })
const page = await browser.newPage()

async function draw(file, width, height, body, omitBackground = false) {
  await page.setViewportSize({ width, height })
  await page.setContent(
    `<style>@font-face{font-family:Source;src:url(data:font/woff2;base64,${font});font-weight:200 900}
     @font-face{font-family:Terminal;src:url(data:font/woff2;base64,${terminal})}
     *{margin:0;box-sizing:border-box}body{font-family:Source;width:${width}px;height:${height}px;overflow:hidden}
     svg{display:block}</style>${body}`,
  )
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: path(`public/${file}`), omitBackground })
  console.log(file)
}

const sized = (size, svg = icon) => svg.replace('<svg ', `<svg width="${size}" height="${size}" `)
// Phones crop these icons to their own shape, so the background must fill the square.
const square = icon.replace('rx="64"', 'rx="0"')
const maskable = square.replace('<path', '<g transform="translate(256 256) scale(.78) translate(-256 -256)"><path').replace('</svg>', '</g></svg>')

const app = await browser.newPage({ viewport: { width: 1560, height: 900 }, reducedMotion: 'reduce' })
await app.goto('http://localhost:4173/options-lab/#hedge')
await app.locator('#many-title').waitFor()
const wide = Number(await app.locator('.crowd').first().getAttribute('width'))
const [prices] = await app.locator('.track-plot').evaluateAll((plots) =>
  plots.map((plot) => [...plot.querySelectorAll('.crowd path, .line-halo, .line-ink')].map((line) => line.outerHTML).join('')),
)

await draw('favicon-48.png', 48, 48, sized(48), true)
await draw('icon-192.png', 192, 192, sized(192), true)
await draw('icon-512.png', 512, 512, sized(512), true)
await draw('icon-maskable-512.png', 512, 512, sized(512, maskable))
await draw('apple-touch-icon.png', 180, 180, sized(180, square))
await draw(
  'preview.png',
  1200,
  630,
  `<style>path{fill:none}.crowd-up{stroke:#2cb67d;stroke-width:1.1;opacity:.55}.crowd-down{stroke:#d93a2b;stroke-width:1.1;opacity:.7}
    .line-halo{stroke:#121417;stroke-width:5}.line-ink{stroke:#e4e6e9;stroke-width:2.4}</style>
  <div style="background:#121417;color:#e4e6e9;width:1200px;height:630px;padding:56px 64px;position:relative">
    <div style="display:flex;align-items:center;gap:18px;font-size:34px;font-weight:600">${sized(52)}Options Lab</div>
    <div style="font:400 80px/1 Terminal;margin-top:36px">Option pricing, hedging and risk</div>
    <div style="font-size:29px;color:#a2a9b3;margin-top:14px">Simulate thousands of futures in your browser. No sign-up.</div>
    <svg width="1200" height="290" viewBox="58 8 ${wide - 72} 149" preserveAspectRatio="none" style="position:absolute;left:0;bottom:16px">${prices}</svg>
  </div>`,
)
await browser.close()
