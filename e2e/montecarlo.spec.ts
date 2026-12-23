import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('./#price')
  await expect(page.getByTestId('simulated')).toHaveText(/^\$\d/)
})

test('the simulated price closes in on the formula', async ({ page }) => {
  await page.getByLabel('Number of paths').selectOption('1000000')
  await expect(page.getByRole('caption')).toHaveText(/1,000,000/)
  const exact = Number((await page.getByTestId('price').innerText()).slice(1))
  const simulated = Number((await page.getByTestId('simulated').innerText()).slice(1))
  expect(Math.abs(simulated - exact)).toBeLessThanOrEqual(0.01)
})

test('new random numbers change the answer, and the method can be compared', async ({ page }) => {
  await page.getByLabel('Number of paths').selectOption('1000')
  await page.getByRole('radio', { name: 'Plain' }).check()
  const seen = new Set([await page.getByTestId('verdict').innerText()])
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'New random numbers' }).click()
    await expect.poll(async () => seen.has(await page.getByTestId('verdict').innerText())).toBe(false)
    seen.add(await page.getByTestId('verdict').innerText())
  }
  const chart = page.getByRole('slider', { name: /Estimate as paths are added/ })
  await chart.focus()
  await chart.press('Home')
  await expect(page.getByTestId('convergence')).toContainText(/^100 paths: Plain \$/)
})

test('handles certain outcomes and says what it prices for American options', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Volatility' }).fill('0')
  await expect(page.getByTestId('verdict')).toHaveText('Nothing is random here, so every path gives the same answer.')
  await page.getByRole('radio', { name: 'American' }).check()
  await expect(page.getByText('This simulates the European version.')).toBeVisible()
})
