// Takes the README screenshots from a running app. Start `npm run preview` first.
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const url = process.argv[2] ?? 'http://localhost:4173/options-lab/'
const folder = fileURLToPath(new URL('../docs/screenshots/', import.meta.url))
mkdirSync(folder, { recursive: true })

const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' })
const shots = [
  ['strategy-desktop', 1280, 1160, '#strategy'],
  ['strategy-mobile', 375, 812, '#strategy'],
  ['pricer-desktop', 1280, 1100, '#price'],
]
for (const [name, width, height, screen] of shots) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 })
  await page.goto(url + screen)
  await page.waitForSelector('.line-accent')
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `${folder}${name}.png` })
}
await browser.close()
