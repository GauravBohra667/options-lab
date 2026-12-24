import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'

let problems: string[]
test.beforeEach(({ page }) => {
  problems = []
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
  page.on('pageerror', (error) => problems.push(error.message))
})
test.afterEach(() => expect(problems).toEqual([]))

/** Opens with the animation finished, unless it is what we are testing. */
async function ready(page: Page, motion: 'reduce' | 'no-preference' = 'reduce') {
  await page.emulateMedia({ reducedMotion: motion })
  await page.goto('./')
  await expect(page.getByRole('heading', { name: 'The same trade, 5,000 times' })).toBeVisible({ timeout: 15_000 })
}

const amount = async (page: Page, id: string) =>
  Number((await page.getByTestId(id).innerText()).split('±')[0]!.replace('\u2212', '-').replace(/[^\d.-]/g, ''))

test('opens on the hedging story and plays by itself', async ({ page }) => {
  await ready(page, 'no-preference')
  await expect(page.getByRole('link', { name: 'Hedging' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('button', { name: 'Bought cheap' })).toHaveAttribute('aria-pressed', 'true')
  const day = page.getByRole('slider', { name: 'Day on the path' })
  const before = Number(await day.inputValue())
  await expect.poll(async () => Number(await day.inputValue())).toBeGreaterThan(before)
  await page.getByRole('button', { name: 'Pause' }).click()
  const paused = await day.inputValue()
  await page.waitForTimeout(400)
  expect(await day.inputValue()).toBe(paused)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.getByText('Final profit or loss')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible()
})

test('stays still for people who ask for less motion', async ({ page }) => {
  await ready(page)
  await expect(page.getByText('Final profit or loss')).toBeVisible()
  await page.getByRole('button', { name: 'Sold high' }).click()
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible()
})

test('shows what hedging does to 60 futures at once', async ({ page }) => {
  await ready(page)
  const crowd = page.getByTestId('crowd')
  const winners = async () => Number((await crowd.innerText()).match(/(\d+) of 60 futures made money/)![1])
  await expect(page.locator('.crowd path')).toHaveCount(120)
  await expect.poll(winners).toBeGreaterThan(55)
  await page.getByRole('button', { name: 'No hedge' }).click()
  await expect.poll(winners).toBeLessThan(40)
  // The legend counts the lines on both charts.
  expect(await page.locator('.crowd .crowd-up').count()).toBe(2 * (await winners()))
})

test('every total agrees with the breakdown', async ({ page }) => {
  await ready(page)
  for (const story of ['Sold high', 'Eaten by costs', 'No hedge', 'Sudden jumps', 'Bought cheap']) {
    await page.getByRole('button', { name: story }).click()
    await expect(page.getByRole('heading', { name: 'The same trade, 5,000 times' })).toBeVisible()
    await expect(async () => {
      expect(await amount(page, 'path-total')).toBe(await amount(page, 'running'))
      expect(await amount(page, 'average-total')).toBe(await amount(page, 'average'))
    }).toPass()
  }
})

test('sudden jumps sort the winners from the losers', async ({ page }) => {
  await ready(page)
  await expect(page.getByTestId('jumps')).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Average jump' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Sudden jumps' }).click()
  await expect(page.getByTestId('jumps')).toContainText(/\d+ jumps? on this path/)
  await expect(page.locator('.time-charts .jump').first()).toBeAttached()
  const table = page.getByRole('table', { name: 'What the jumps did' })
  const cells = (row: number) => table.getByRole('row').nth(row).getByRole('cell').allInnerTexts()
  await expect(async () => {
    const [calm, jumped] = [await cells(1), await cells(2)]
    const count = (row: string[]) => Number(row[0]!.replace(',', ''))
    expect(count(calm) + count(jumped)).toBe(5_000)
    expect(calm[2]).toContain('+$')
    expect(jumped[2]).toContain('\u2212$')
  }).toPass()
  await page.getByRole('button', { name: 'worst path' }).click()
  await expect(page.getByTestId('why')).toContainText('faster than any hedge could follow')
  await page.getByRole('textbox', { name: 'Jumps a year' }).fill('0')
  await expect(table).toHaveCount(0)
  await expect(page.getByTestId('jumps')).toHaveCount(0)
})

test('watching the best and worst paths shows those paths', async ({ page }) => {
  await ready(page)
  await page.getByRole('button', { name: 'worst path' }).click()
  await expect(page.getByTestId('why')).toContainText('You lost money')
  const worst = await amount(page, 'running')
  await page.getByRole('button', { name: 'best path' }).click()
  await expect(page.getByTestId('why')).toContainText('You made money')
  expect(await amount(page, 'running')).toBeGreaterThan(worst + 300)
  const title = page.getByRole('heading', { name: /One possible future/ })
  const before = await title.innerText()
  await page.getByRole('button', { name: 'Another path' }).click()
  await expect(title).not.toHaveText(before)
})

test('controls change the result', async ({ page }) => {
  await ready(page)
  const average = await amount(page, 'average')
  await page.getByRole('textbox', { name: 'Realised volatility' }).fill('10')
  await expect(page.getByTestId('average')).toContainText('\u2212')
  await expect(page.getByText('Your own setup')).toBeVisible()
  await page.getByRole('radio', { name: 'Sell' }).check()
  await expect(page.getByTestId('average')).toContainText('+')
  await page.getByRole('combobox', { name: 'How often to hedge' }).selectOption('never')
  await expect(page.getByTestId('hedge')).toHaveText('No hedge')
  await page.getByRole('button', { name: 'Reset to the example' }).click()
  await expect.poll(() => amount(page, 'average')).toBe(average)
})

test('a hedged result hardly depends on the direction', async ({ page }) => {
  await ready(page)
  await page.getByText('Option and market').click()
  const at = async (yearly: string) => {
    await page.getByRole('textbox', { name: 'Yearly return' }).fill(yearly)
    await expect(page.getByRole('heading', { name: 'The same trade, 5,000 times' })).toBeVisible()
    await page.waitForTimeout(1_500)
    return amount(page, 'average')
  }
  expect(Math.abs((await at('40')) - (await at('-40')))).toBeLessThan(30)
})

test('explains bad input and keeps the last good result', async ({ page }) => {
  await ready(page)
  await page.getByText('Option and market').click()
  await page.getByRole('textbox', { name: 'Days to expiry' }).fill('2.5')
  await expect(page.getByRole('alert')).toHaveText('Enter a whole number.')
  await page.getByRole('textbox', { name: 'Days to expiry' }).fill('400')
  await expect(page.getByRole('alert')).toHaveText('Enter a number from 1 to 365.')
  await expect(page.getByTestId('average')).toContainText('$')
})

test('extreme inputs work without sideways scrolling', async ({ page }) => {
  await ready(page)
  await page.getByText('Option and market').click()
  await page.getByText('Show the maths').click()
  for (const [days, implied, realised, covered] of [['1', '1', '0', '1'], ['365', '300', '300', '1000000'], ['30', '300', '0', '1000000']]) {
    await page.getByRole('textbox', { name: 'Days to expiry' }).fill(days!)
    await page.getByRole('textbox', { name: 'Implied volatility' }).fill(implied!)
    await page.getByRole('textbox', { name: 'Realised volatility' }).fill(realised!)
    await page.getByRole('textbox', { name: 'Shares covered' }).fill(covered!)
    await expect(page.getByText(`${days} of ${days}`)).toBeVisible()
    await expect(page.getByRole('heading', { name: 'The same trade, 5,000 times' })).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('main')).not.toContainText(/NaN|undefined|Infinity/)
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(extra, days).toBeLessThanOrEqual(0)
  }
})

test('charts can be read and moved with the keyboard', async ({ page }) => {
  await ready(page)
  const day = page.getByRole('slider', { name: 'Day on the path' })
  await day.press('Home')
  await expect(day).toHaveAttribute('aria-valuetext', /^Day 0 of 45: share \$100\.00/)
  await expect(page.getByText('Profit or loss so far')).toBeVisible()
  const bars = page.getByRole('slider', { name: /How often each result/ })
  await bars.press('ArrowRight')
  await expect(page.getByTestId('bar')).toHaveText(/ to .*: [\d,]+ paths, [\d.]+%/)
})

test('inputs survive a reload', async ({ page }) => {
  await ready(page)
  await page.getByRole('textbox', { name: 'Realised volatility' }).fill('44')
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Realised volatility' })).toHaveValue('44')
})

test('old links to a strategy still open it', async ({ page }) => {
  await page.goto('./#strategy?s=31&d=90&r=5&q=0&m=100&legs=b1c30v30p3,s1c35v25p1')
  await expect(page.getByTestId('break-even')).toHaveText('$32.00')
})

test('a failed download is explained in plain English', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ serviceWorkers: 'block', baseURL })
  await context.route('**/*.wasm', (route) => route.abort())
  const page = await context.newPage()
  await page.goto('./')
  await expect(page.getByRole('alert')).toContainText('Check your connection, then reload the page.')
  await expect(page.getByRole('button', { name: 'Reload the page' })).toBeVisible()
  await context.close()
})

for (const theme of ['dark', 'light']) {
  test(`hedging screen has no detectable accessibility problems (${theme})`, async ({ page }) => {
    await ready(page)
    if (theme === 'light') await page.getByRole('button', { name: 'Light mode' }).click()
    await page.getByText('Option and market').click()
    await page.getByText('Show the maths').click()
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
  })
}
