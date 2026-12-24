import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'

let problems: string[]
test.beforeEach(({ page }) => {
  problems = []
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
  page.on('pageerror', (error) => problems.push(error.message))
})
test.afterEach(() => expect(problems).toEqual([]))

async function save(page: Page, name: string) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save as image' }).click(),
  ])
  expect(download.suggestedFilename()).toBe(name)
  await expect(page.getByRole('button', { name: 'Image saved' })).toBeVisible()
  const file = readFileSync(await download.path())
  // The PNG signature, then the width and height.
  expect(file.subarray(1, 4).toString()).toBe('PNG')
  expect([file.readUInt32BE(16), file.readUInt32BE(20)]).toEqual([2400, 1350])
  return file
}

/** How many different colours are in the chart part. A blank one has two or three. */
const colours = (page: Page, file: Buffer) =>
  page.evaluate(async (data) => {
    const image = new Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 600
    canvas.height = 150
    const context = canvas.getContext('2d')!
    context.drawImage(image, 300, 600, 1800, 500, 0, 0, 600, 150)
    return new Set(new Uint32Array(context.getImageData(0, 0, 600, 150).data.buffer)).size
  }, file.toString('base64'))

test('saves a picture of the hedging result', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('./')
  const file = await save(page, 'options-lab-hedging.png')
  expect(await colours(page, file)).toBeGreaterThan(50)
})

test('saves a picture of a strategy', async ({ page }) => {
  await page.goto('./#strategy')
  const file = await save(page, 'options-lab-strategy.png')
  expect(await colours(page, file)).toBeGreaterThan(10)
})
