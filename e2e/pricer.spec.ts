import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

// Any console error or failed request fails the test.
test.beforeEach(async ({ page }) => {
  const problems: string[] = []
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('requestfailed', (request) => problems.push(`${request.url()} ${request.failure()?.errorText}`))
  await page.goto('./#price')
  await expect(page.getByTestId('price')).toHaveText(/^\$\d/)
  test.info().annotations.push({ type: 'problems', description: '' })
  ;(page as unknown as { problems: string[] }).problems = problems
})
test.afterEach(async ({ page }) => {
  expect((page as unknown as { problems: string[] }).problems).toEqual([])
})

async function fill(page: import('@playwright/test').Page, values: Record<string, string>) {
  for (const [label, value] of Object.entries(values)) {
    await page.getByRole('textbox', { name: label }).fill(value)
  }
}
const HULL = {
  'Share price': '42',
  'Strike price': '40',
  'Days to expiry': '182.5',
  Volatility: '20',
  'Interest rate': '10',
  'Dividend yield': '0',
}

test('opens on a worked example and prices the textbook option', async ({ page }) => {
  await fill(page, HULL)
  await expect(page.getByTestId('price')).toHaveText('$4.76')
  await page.getByRole('radio', { name: 'Put' }).check()
  await expect(page.getByTestId('price')).toHaveText('$0.81')
})

test('sliders update the price', async ({ page }) => {
  const before = await page.getByTestId('price').textContent()
  await page.getByRole('slider', { name: 'Volatility slider' }).press('ArrowRight')
  await expect(page.getByTestId('price')).not.toHaveText(before!)
  await expect(page.getByRole('textbox', { name: 'Volatility' })).toHaveValue('26')
})

test('shows the early exercise premium', async ({ page }) => {
  await fill(page, { ...HULL, 'Share price': '36', 'Days to expiry': '365', 'Interest rate': '6' })
  await page.getByRole('radio', { name: 'Put' }).check()
  await page.getByRole('radio', { name: 'American' }).check()
  await expect(page.getByTestId('price')).toHaveText(/^\$4\.4[89]$/)
  await expect(page.getByTestId('premium')).toContainText('$3.84')
})

test('solves implied volatility and explains impossible prices', async ({ page }) => {
  await fill(page, HULL)
  const price = page.getByRole('textbox', { name: 'Market price' })
  await price.fill('4.7594')
  await expect(page.getByTestId('iv')).toHaveText('20.00%')
  await price.fill('1')
  await expect(page.getByTestId('iv-error')).toContainText('too low')
  await price.fill('50')
  await expect(page.getByTestId('iv-error')).toContainText('too high')
})

test('handles expiry and zero volatility', async ({ page }) => {
  await fill(page, { ...HULL, 'Days to expiry': '0' })
  await expect(page.getByTestId('price')).toHaveText('$2.00')
  await expect(page.getByTestId('iv-error')).toContainText('expired')
  await fill(page, { 'Share price': '40' })
  await expect(page.getByTestId('price')).toHaveText('$0.00')
  await expect(page.getByTestId('gamma')).toHaveText('Undefined')
  await fill(page, { ...HULL, Volatility: '0' })
  // 42 - 40 e^(-0.05)
  await expect(page.getByTestId('price')).toHaveText('$3.95')
})

test('explains bad input without losing the last answer', async ({ page }) => {
  const before = await page.getByTestId('price').textContent()
  await fill(page, { 'Share price': 'abc' })
  await expect(page.getByText('Enter a number.')).toBeVisible()
  await expect(page.getByTestId('price')).toHaveText(before!)
})

test('works from the keyboard', async ({ page }) => {
  const term = page.getByRole('button', { name: 'Delta' })
  await term.focus()
  await expect(page.getByRole('tooltip')).toContainText('$1')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  const chart = page.getByRole('slider', { name: /Option value and payoff/ })
  const before = await chart.getAttribute('aria-valuetext')
  await chart.press('ArrowRight')
  await expect(chart).not.toHaveAttribute('aria-valuetext', before!)
})

test('keeps inputs after a reload and remembers the theme', async ({ page }) => {
  await fill(page, { 'Share price': '77' })
  await page.getByRole('button', { name: 'Light mode' }).click()
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Share price' })).toHaveValue('77')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
})

test('never scrolls sideways, even with huge numbers', async ({ page }) => {
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(await overflow()).toBeLessThanOrEqual(0)
  await fill(page, { 'Share price': '999999', 'Strike price': '0.01' })
  await page.getByRole('radio', { name: 'American' }).check()
  await page.getByText('Show the maths').click()
  const tables = page.getByText('View as a table')
  await expect(tables).toHaveCount(2)
  for (const table of await tables.all()) await table.click()
  await expect(page.getByTestId('price')).toHaveText(/^\$99/)
  expect(await overflow()).toBeLessThanOrEqual(0)
})

for (const theme of ['dark', 'light']) {
  test(`has no detectable accessibility problems (${theme})`, async ({ page }) => {
    if (theme === 'light') await page.getByRole('button', { name: 'Light mode' }).click()
    await page.getByRole('radio', { name: 'American' }).check()
    await page.getByText('Show the maths').click()
    await expect(page.getByTestId('premium')).toBeVisible()
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
  })
}
