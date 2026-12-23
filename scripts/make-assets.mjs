// Draws the icons and share preview image from icon.svg, using installed Chrome.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const path = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url))
const icon = readFileSync(path('public/icon.svg'), 'utf8')
const font = readFileSync(path('node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2')).toString('base64')

const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' })
const page = await browser.newPage()

async function draw(file, width, height, body, omitBackground = false) {
  await page.setViewportSize({ width, height })
  await page.setContent(
    `<style>@font-face{font-family:Geist;src:url(data:font/woff2;base64,${font});font-weight:100 900}
     *{margin:0;box-sizing:border-box}body{font-family:Geist;width:${width}px;height:${height}px;overflow:hidden}
     svg{display:block}</style>${body}`,
  )
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: path(`public/${file}`), omitBackground })
  console.log(file)
}

const sized = (size, svg = icon) => svg.replace('<svg ', `<svg width="${size}" height="${size}" `)
// Phones crop these icons to their own shape, so the background must fill the square.
const square = icon.replace('rx="112"', 'rx="0"')
const maskable = square.replace('<path', '<g transform="translate(256 256) scale(.78) translate(-256 -256)"><path').replace('</svg>', '</g></svg>')

// A smooth curve hugging the payoff line's bend, for the preview image.
const curveY = (x) => 340 - (260 / 240) * 0.5 * (x - 300 + Math.hypot(x - 300, 95))
const curve = Array.from({ length: 105 }, (_, i) => `${i ? 'L' : 'M'}${20 + i * 5} ${curveY(20 + i * 5).toFixed(1)}`).join('')

await draw('favicon-48.png', 48, 48, sized(48), true)
await draw('icon-192.png', 192, 192, sized(192), true)
await draw('icon-512.png', 512, 512, sized(512), true)
await draw('icon-maskable-512.png', 512, 512, sized(512, maskable))
await draw('apple-touch-icon.png', 180, 180, sized(180, square))
await draw(
  'preview.png',
  1200,
  630,
  `<div style="background:#0d1014;color:#e8eaed;width:1200px;height:630px;padding:72px;position:relative">
    <div style="display:flex;align-items:center;gap:20px;font-size:34px;font-weight:600">${sized(64)}Options Lab</div>
    <div style="font-size:76px;font-weight:600;letter-spacing:-2.5px;line-height:1.05;margin-top:56px;width:640px">See what a trade could make or lose.</div>
    <div style="font-size:30px;color:#9aa3af;margin-top:30px;width:520px;line-height:1.35">Free, private and right in your browser.</div>
    <svg width="560" height="400" viewBox="0 0 560 400" style="position:absolute;right:0;bottom:60px" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path d="M20 340H300L540 80" stroke="#5b6573" stroke-width="5"/>
      <path d="${curve}" stroke="#e8b04b" stroke-width="8"/>
      <circle cx="330" cy="${curveY(330).toFixed(1)}" r="13" fill="#e8b04b" stroke="#0d1014" stroke-width="5"/>
    </svg>
  </div>`,
)
await browser.close()
