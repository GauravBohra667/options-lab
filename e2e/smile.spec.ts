import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'

const problems = new WeakMap<Page, string[]>()

// Any console error or failed request fails the test.
test.beforeEach(async ({ page }) => {
  const found: string[] = []
  problems.set(page, found)
  page.on('console', (message) => message.type() === 'error' && found.push(message.text()))
  page.on('pageerror', (error) => found.push(error.message))
  page.on('requestfailed', (request) => found.push(`${request.url()} ${request.failure()?.errorText}`))
  await page.goto('./#smile')
  await expect(page.getByTestId('middle')).toHaveText(/^\d+\.\d%$/)
})
test.afterEach(({ page }) => {
  expect(problems.get(page)).toEqual([])
})

const open = (page: Page, text: string, name = 'chain.csv') =>
  page.getByLabel('Open a CSV file').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) })

const FAIR = `type,strike,days,bid,ask,underlying
put,90,91,1.02,1.08,100
call,90,91,11.55,11.75,100
put,100,91,4.02,4.12,100
call,100,91,4.75,4.87,100
put,110,91,10.60,10.80,100
call,110,91,1.45,1.52,100`

test('opens on a sample that is clearly labelled synthetic', async ({ page }) => {
  await expect(page.getByTestId('source')).toContainText('Synthetic sample')
  await expect(page.getByTestId('source')).toContainText('Not market data')
  await expect(page.getByRole('heading', { name: /volatility smile/ })).toContainText('Synthetic sample')
  await expect(page.getByTestId('middle')).toHaveText('21.0%')
  await expect(page.getByTestId('read')).toHaveText('77')
  await expect(page.getByText('105 call is back to front')).toBeVisible()
  await expect(page.getByText('110 call costs more than the 105 call')).toBeVisible()
  await expect(page.getByText('70 call is too cheap')).toBeVisible()
})

test('opens a file, works out its volatility and drops the synthetic label', async ({ page }) => {
  await open(page, FAIR)
  await expect(page.getByTestId('source')).toContainText('chain.csv 6 quotes')
  await expect(page.getByText('Synthetic sample')).toHaveCount(0)
  await expect(page.getByTestId('read')).toHaveText('6')
  await expect(page.getByTestId('arbitrage')).toHaveText('0')
  await expect(page.getByText('Nothing. Every quote passes every check.')).toBeVisible()
  await page.reload()
  await expect(page.getByTestId('source')).toContainText('chain.csv')
  await page.getByRole('button', { name: 'Back to the sample' }).click()
  await expect(page.getByTestId('source')).toContainText('Synthetic sample')
})

test('explains a file it cannot use and keeps the last good one', async ({ page }) => {
  await open(page, 'name,age\nSam,40', 'people.csv')
  await expect(page.getByRole('alert')).toContainText('people.csv was not loaded. The first line needs column names.')
  await expect(page.getByTestId('read')).toHaveText('77')
  await open(page, `x${'y'.repeat(2_000_001)}`, 'huge.csv')
  await expect(page.getByRole('alert')).toContainText('bigger than 2 MB')
  await open(page, `${FAIR}\nswap,1,2,3,4,5`)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.getByText('1 row was skipped').click()
  await expect(page.getByTestId('skipped')).toContainText('Line 8: type is not call or put')
})

test('text in a file is shown as text, never run', async ({ page }) => {
  await open(page, FAIR, '<img src=x onerror=alert(1)>.csv')
  await expect(page.getByTestId('source')).toContainText('<img src=x')
  await expect(page.locator('main img')).toHaveCount(0)
})

test('spots a wrong share price and offers the one that fits', async ({ page }) => {
  await page.getByText('Paste instead').click()
  await page.getByLabel('CSV text').fill(FAIR.replaceAll(',100\n', '\n').replace(',underlying', '').replace(/,100$/, ''))
  await page.getByRole('button', { name: 'Use this text' }).click()
  await expect(page.getByTestId('source')).toContainText('Pasted text')
  await page.getByRole('textbox', { name: 'Share price' }).fill('4000')
  await expect(page.getByTestId('mismatch')).toContainText('Check your share price')
  await expect(page.getByTestId('arbitrage')).toHaveText('0')
  await page.getByRole('button', { name: /^Use a share price of \$(99|100)\.\d\d$/ }).click()
  await expect(page.getByTestId('mismatch')).toHaveCount(0)
  await expect(page.getByTestId('middle')).toHaveText(/^2\d\.\d%$/)
})

test('a file with dates asks when the prices were taken', async ({ page }) => {
  await open(page, 'type,strike,expiry,bid,ask\ncall,100,2031-03-31,4.7,4.9\nput,100,2031-03-31,4.0,4.1')
  const date = page.getByLabel('Prices taken on')
  await date.fill('2031-01-01')
  await expect(page.getByRole('button', { name: '89 days' })).toBeVisible()
  await date.fill('2031-04-02')
  await expect(page.getByRole('alert')).toContainText('already expired')
  await expect(page.getByRole('button', { name: '89 days' })).toBeVisible()
})

test('switches expiry and side, and reads from the keyboard', async ({ page }) => {
  await page.getByRole('button', { name: '182 days' }).click()
  await expect(page.getByRole('button', { name: '182 days' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('radio', { name: 'Puts' }).check()
  const chart = page.getByRole('slider', { name: /Implied volatility by strike/ })
  await chart.focus()
  await chart.press('End')
  await expect(page.getByTestId('smile-readout')).toContainText(/^1\d\d put: \d+\.\d%/)
  await page.getByText('All quotes for 182 days').click()
  await expect(page.getByRole('row', { name: /^70 call/ })).toContainText('Arbitrage')
})

test('copes with 5,000 quotes and never scrolls sideways', async ({ page }) => {
  const rows = Array.from({ length: 5_000 }, (_, i) => `${i % 2 ? 'put' : 'call'},${1000 + i * 100},${1 + (i % 25)},${i},${i * 3 + 1}`)
  await open(page, `type,strike,days,bid,ask\n${rows.join('\n')}`)
  await expect(page.getByTestId('read')).toHaveText('5,000')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

for (const theme of ['dark', 'light']) {
  test(`smile screen has no detectable accessibility problems (${theme})`, async ({ page }) => {
    if (theme === 'light') await page.getByRole('button', { name: 'Light mode' }).click()
    for (const closed of await page.locator('details > summary').all()) await closed.click()
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
  })
}
