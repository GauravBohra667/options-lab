import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { expect, test } from '@playwright/test'

const waitForOfflineCopy = (page: import('@playwright/test').Page) =>
  page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })

test('works offline after the first visit, engine included', async ({ page, context }) => {
  await page.goto('./')
  await expect(page.getByTestId('price')).toHaveText(/^\$\d/)
  await waitForOfflineCopy(page)
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('textbox', { name: 'Volatility' }).fill('50')
  await expect(page.getByTestId('price')).toHaveText(/^\$\d/)
  await expect(page.getByRole('textbox', { name: 'Volatility' })).toHaveValue('50')
})

test('is installable', async ({ page, request }) => {
  await page.goto('./')
  const href = await page.locator('link[rel="manifest"]').getAttribute('href')
  const manifestUrl = new URL(href!, page.url())
  const manifest = await (await request.get(manifestUrl.href)).json()
  expect(manifest).toMatchObject({ name: 'Options Lab', display: 'standalone' })
  for (const icon of manifest.icons) {
    const response = await request.get(new URL(icon.src, manifestUrl).href)
    expect(response.headers()['content-type']).toBe('image/png')
  }
})

// Serves a copy of the build from its own port, then publishes a "new version"
// to it: a changed page plus the changed fingerprint a real build would make.
test.describe('publishing an update', () => {
  test.skip(!!process.env.LIVE_URL, 'needs a server it can change')

  const types: Record<string, string> = {
    '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
  }

  async function host() {
    const folder = mkdtempSync(join(tmpdir(), 'options-lab-'))
    cpSync('dist', folder, { recursive: true })
    const server = createServer((request, response) => {
      const path = decodeURIComponent(new URL(request.url!, 'http://x').pathname).replace(/^\/options-lab\//, '')
      try {
        const file = join(folder, normalize(path || 'index.html'))
        // The same caching GitHub Pages uses.
        response.setHeader('Cache-Control', 'max-age=600')
        response.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream')
        response.end(readFileSync(file))
      } catch {
        response.writeHead(404).end()
      }
    })
    await new Promise<void>((resolve) => server.listen(0, resolve))
    return {
      url: `http://localhost:${(server.address() as AddressInfo).port}/options-lab/`,
      publish() {
        const page = join(folder, 'index.html')
        writeFileSync(page, readFileSync(page, 'utf8').replace(/<title>.*?<\/title>/, '<title>New version</title>'))
        const worker = join(folder, 'sw.js')
        const before = readFileSync(worker, 'utf8')
        const after = before.replace(/(url:"index\.html",revision:")[^"]+/, '$1updated').replace(/(revision:")[^"]+(",url:"index\.html")/, '$1updated$2')
        expect(after).not.toBe(before)
        writeFileSync(worker, after)
      },
      close() {
        server.close()
        server.closeAllConnections()
        rmSync(folder, { recursive: true })
      },
    }
  }

  test('returning visitors get the new version by themselves', async ({ page }) => {
    const site = await host()
    try {
      await page.goto(site.url)
      await waitForOfflineCopy(page)
      await page.reload()
      await expect(page).toHaveTitle(/Options Lab/)
      site.publish()
      await page.goto(site.url)
      await expect(page).toHaveTitle('New version', { timeout: 15_000 })
    } finally {
      site.close()
    }
  })

  test('someone mid-task is asked first and keeps their inputs', async ({ page }) => {
    const site = await host()
    try {
      await page.goto(site.url)
      await waitForOfflineCopy(page)
      await page.reload()
      await page.getByRole('textbox', { name: 'Share price' }).click()
      await page.keyboard.type('88')
      site.publish()
      // What the app does by itself every hour and when it returns to view.
      await page.evaluate(async () => {
        await (await navigator.serviceWorker.getRegistration())?.update()
      })
      const button = page.getByRole('button', { name: 'Update now' })
      await expect(button).toBeVisible({ timeout: 15_000 })
      await expect(page).toHaveTitle(/Options Lab/)
      await button.click()
      await expect(page).toHaveTitle('New version', { timeout: 15_000 })
      await expect(page.getByRole('textbox', { name: 'Share price' })).toHaveValue('88')
    } finally {
      site.close()
    }
  })
})
