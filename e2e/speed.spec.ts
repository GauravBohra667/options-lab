import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

let problems: string[]
test.beforeEach(({ page }) => {
  problems = []
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
  page.on('pageerror', (error) => problems.push(error.message))
})
test.afterEach(() => expect(problems).toEqual([]))

// Who wins is not checked: it depends on the device, and the page reports it.
test('times both languages and reports what it measured', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('link', { name: 'Speed test' }).click()
  await expect(page.getByRole('heading', { name: 'Speed test', level: 1 })).toBeVisible()
  await expect(page.locator('main').getByRole('status')).toHaveText('Measured on this device just now.', { timeout: 60_000 })
  for (const task of ['formula', 'tree', 'hedge']) {
    const race = page.getByTestId(`race-${task}`)
    await expect(race.getByTestId('verdict')).toHaveText(/^(Rust|TypeScript) was \d+\.\d times as fast\.$|^Too close to call\.$/)
    for (const row of await race.locator('dd b').allInnerTexts()) expect(row).toMatch(/^[1-9]\d* µs$|^\d+\.\d+ ms$/)
  }
  await page.getByText('How it is measured').click()
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(extra).toBeLessThanOrEqual(0)

  await page.getByRole('button', { name: 'Measure again' }).click()
  await expect(page.locator('main').getByRole('status')).toContainText('Measuring 1 of 3')
  // Leaving part way through must not disturb the rest of the app.
  await page.getByRole('link', { name: 'Hedging' }).click()
  await expect(page.getByRole('heading', { name: 'The same trade, 5,000 times' })).toBeVisible({ timeout: 15_000 })
})
