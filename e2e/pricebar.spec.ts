import { expect, test } from '@playwright/test'

test('on a phone the price stays in view while using the controls', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'phones only')
  await page.goto('./#price')
  await expect(page.getByTestId('price')).toHaveText(/^\$\d/)
  await expect(page.locator('.price-bar')).toHaveCount(0)
  await page.getByRole('slider', { name: 'Dividend yield slider' }).scrollIntoViewIfNeeded()
  await page.mouse.wheel(0, 300)
  await expect(page.locator('.price-bar')).toBeVisible()
})
