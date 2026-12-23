import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'

let problems: string[]
test.beforeEach(({ page }) => {
  problems = []
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
  page.on('pageerror', (error) => problems.push(error.message))
})
test.afterEach(() => expect(problems).toEqual([]))

// Hull's bull spread, as a link: buy the 30 call at 3, sell the 35 call at 1.
const HULL = './#strategy?s=31&d=90&r=5&q=0&m=100&legs=b1c30v30p3,s1c35v25p1'

async function ready(page: Page, url = './#strategy') {
  await page.goto(url)
  await expect(page.getByTestId('cost')).toHaveText(/^\$\d/)
}

test('opens on a worked example', async ({ page }) => {
  await ready(page)
  await expect(page.getByRole('button', { name: 'Vertical spread' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('profit')).toContainText('$0.00')
  await expect(page.getByText(/this makes money if the share ends above \$10\d/)).toBeVisible()
})

test('a shared link opens the exact position with the textbook results', async ({ page }) => {
  await ready(page, HULL)
  await expect(page.getByTestId('cost')).toHaveText('$200.00')
  await expect(page.getByTestId('max-profit')).toContainText('+$300.00')
  await expect(page.getByTestId('max-loss')).toContainText('\u2212$200.00')
  await expect(page.getByTestId('break-even')).toHaveText('$32.00')
})

test('says unlimited only where it is true', async ({ page }) => {
  await ready(page)
  const limits: Record<string, [RegExp, RegExp]> = {
    Call: [/^Unlimited$/, /\$/], Put: [/\$/, /\$/], 'Covered call': [/\$/, /\$/], 'Protective put': [/^Unlimited$/, /\$/],
    'Vertical spread': [/\$/, /\$/], Straddle: [/^Unlimited$/, /\$/], Strangle: [/^Unlimited$/, /\$/], 'Iron condor': [/\$/, /\$/],
  }
  for (const [name, [profit, loss]] of Object.entries(limits)) {
    await page.getByRole('button', { name, exact: true }).click()
    await expect(page.getByRole('heading', { name: `${name}: the risk at expiry` })).toBeVisible()
    await expect(page.getByTestId('max-profit')).toHaveText(profit)
    await expect(page.getByTestId('max-loss')).toHaveText(loss)
  }
  await page.getByRole('button', { name: 'Call', exact: true }).click()
  await page.getByRole('radio', { name: 'Sell' }).check()
  await expect(page.getByTestId('max-loss')).toHaveText('Unlimited')
  await expect(page.getByText('You receive now')).toBeVisible()
})

test('sliders change the result at once', async ({ page }) => {
  await ready(page, HULL)
  await page.getByRole('textbox', { name: 'Days left' }).fill('0')
  await page.getByRole('textbox', { name: 'Share price', exact: true }).fill('34')
  await expect(page.getByTestId('profit')).toContainText('+$200.00')
  await page.getByRole('textbox', { name: 'Share price', exact: true }).fill('30')
  await expect(page.getByTestId('profit')).toContainText('\u2212$200.00')
  await page.getByRole('button', { name: 'Back to today' }).click()
  const before = await page.getByTestId('profit').textContent()
  await page.getByRole('slider', { name: 'Volatility change slider' }).press('ArrowRight')
  await expect(page.getByTestId('profit')).not.toHaveText(before!)
})

test('edits up to six legs', async ({ page }) => {
  await ready(page)
  const add = page.getByRole('button', { name: 'Add a leg' })
  for (let i = 0; i < 4; i++) await add.click()
  await expect(page.getByText('maximum of 6 legs')).toBeVisible()
  await expect(page.getByRole('heading', { name: /Custom position/ })).toBeVisible()
  await page.getByRole('combobox', { name: 'Leg 6: type' }).selectOption('stock')
  await expect(page.getByRole('group', { name: 'Leg 6: Buy 1 share', exact: true })).toBeVisible()
  while (await page.getByRole('button', { name: /^Remove leg 2/ }).count()) {
    await page.getByRole('button', { name: /^Remove leg 2/ }).click()
  }
  await expect(page.getByRole('button', { name: /^Remove leg/ })).toHaveCount(0)
})

test('uses the price really paid and the contract size', async ({ page }) => {
  await ready(page, './#strategy?s=100&d=30&r=4&q=0&m=100&legs=b2c100v25')
  await page.getByRole('textbox', { name: 'Price paid' }).fill('4')
  await expect(page.getByTestId('cost')).toHaveText('$800.00')
  await expect(page.getByTestId('break-even')).toHaveText('$104.00')
  await page.getByRole('textbox', { name: 'Shares per contract' }).fill('10')
  await expect(page.getByTestId('cost')).toHaveText('$80.00')
  await page.getByRole('button', { name: 'Use the model price' }).click()
  await expect(page.getByTestId('profit')).toContainText('$0.00')
})

test('an untouched preset follows a new share price', async ({ page }) => {
  await ready(page)
  await page.getByRole('button', { name: 'Straddle' }).click()
  await page.getByRole('textbox', { name: 'Share price now' }).fill('250')
  await expect(page.getByRole('textbox', { name: 'Strike price' }).first()).toHaveValue('250')
  await expect(page.getByRole('button', { name: 'Straddle' })).toHaveAttribute('aria-pressed', 'true')
})

test('copies a link that reopens the same position', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await ready(page)
  await page.getByRole('button', { name: 'Iron condor' }).click()
  await page.getByRole('textbox', { name: 'Contracts' }).first().fill('3')
  const [cost, breakEven] = [await settled(page, 'cost'), await settled(page, 'break-even')]
  await page.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible()
  const link = await page.evaluate(() => navigator.clipboard.readText())
  await expect(page).toHaveURL(link)
  const other = await context.newPage()
  await other.goto(link)
  await expect(other.getByTestId('cost')).toHaveText(cost)
  await expect(other.getByTestId('break-even')).toHaveText(breakEven)
})

async function settled(page: Page, id: string) {
  let previous = ''
  await expect(async () => {
    const text = (await page.getByTestId(id).textContent())!
    const same = text === previous
    previous = text
    expect(same).toBe(true)
  }).toPass()
  return previous
}

test('explains a damaged link and still works', async ({ page }) => {
  await ready(page, './#strategy?s=100&legs=nonsense')
  await expect(page.getByRole('alert')).toContainText('damaged')
  await page.getByRole('button', { name: 'Straddle' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('the heatmap gives a signed number in every cell', async ({ page }) => {
  await ready(page, HULL)
  const cells = await page.locator('.heat td').allTextContents()
  const rows = await page.locator('.heat tbody tr').count()
  expect(rows).toBeGreaterThanOrEqual(8)
  expect(cells.length / rows).toBeGreaterThanOrEqual(4)
  for (const cell of cells) expect(cell).toMatch(/^([+\u2212]\$[\d.,]+[KM]?|\$0)$/)
  await expect(page.getByRole('columnheader', { name: /Expiry/ })).toBeVisible()
})

test('handles expiry today and huge prices without sideways scrolling', async ({ page }) => {
  for (const link of ['s=100&d=0&r=4&q=1&m=100&legs=b1c100v25,b1p100v0', 's=1000000&d=3650&r=100&q=0&m=100000&legs=s100000c999999.99v1000,b99999s']) {
    await page.goto('about:blank')
    await ready(page, `./#strategy?${link}`)
    await page.getByText('Show the maths').click()
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(extra, link).toBeLessThanOrEqual(0)
  }
})

for (const theme of ['dark', 'light']) {
  test(`strategy screen has no detectable accessibility problems (${theme})`, async ({ page }) => {
    await ready(page)
    if (theme === 'light') await page.getByRole('button', { name: 'Light mode' }).click()
    await page.getByRole('button', { name: 'Iron condor' }).click()
    await page.getByRole('textbox', { name: 'Volatility change' }).fill('5')
    await page.getByText('Show the maths').click()
    await expect(page.getByTestId('break-even')).toHaveText(/ and /)
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
  })
}
