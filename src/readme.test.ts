import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { Engine } from './engine/engine'
import { METHODS } from './engine/protocol'
import { EXAMPLE, PATHS, STORIES, toEngine } from './hedge/hedge'
import { summarise } from './hedge/stats'
import { money, number, signedMoney } from './lib/format'

/** Every result quoted in the README and on the maths page is worked out again here, over tens of thousands of paths. */
it('quotes real results in the README and on the maths page', async () => {
  const { instance } = await WebAssembly.instantiate(readFileSync('src/engine/engine.wasm'), {})
  const engine = new Engine(instance)
  const readme = readFileSync('README.md', 'utf8')
  const maths = readFileSync('docs/maths.md', 'utf8')

  const option = { kind: 'call' as const, spot: 100, strike: 105, time: 90 / 365, rate: 0.04, dividend: 0.01, vol: 0.25 }
  const last = engine.monteCarlo(option, 1, [100_000])[0]!
  const names = { plain: 'Plain', antithetic: 'Antithetic pairs', control: 'Control variate', both: 'Both' }
  const rows = METHODS.map((method) => {
    const { price, standardError } = last[method]
    const factor = (last.plain.standardError / standardError) ** 2
    return `| ${names[method]} | $${number(price, 4)} | $${number(standardError, 4)} | ${number(factor, 1)}× |`
  })
  for (const page of [readme, maths]) {
    expect(page).toContain(rows.join('\n'))
    expect(page).toContain(`The exact price is $${number(engine.european(option).price, 4)}.`)
  }

  const hedge = toEngine(EXAMPLE)
  const { profits, sums } = engine.hedgeBatch(hedge, 0, PATHS)
  const { mean, standardError } = summarise(profits)
  const costs = -sums.costs / PATHS
  const { tradedPrice, fairPrice } = engine.hedgePath(hedge, 0)
  const theory = hedge.quantity * (fairPrice - tradedPrice) * Math.exp(hedge.option.rate * hedge.option.time)
  expect(maths).toContain(
    `gives an average of ${money(theory)} before costs. The 5,000 simulated paths average ${money(mean)} after ${money(costs)} of trading costs, so about ${money(mean + costs)} before them, with a standard error of ${money(standardError)}.`,
  )
  expect(readme).toContain(
    `that gives ${money(theory)}. The 5,000 simulated paths average ${money(mean + costs)} before trading costs, with a standard error of ${money(standardError)}.`,
  )
  expect(Math.abs(mean + costs - theory)).toBeLessThan(2 * standardError)

  const story = (name: string) => toEngine({ ...EXAMPLE, ...STORIES.find((s) => s.name === name)!.setup })
  const [smooth, jumpy] = [story('Sold high'), story('Sudden jumps')]
  const table = [['Once a week', 28], ['Once a day', 4], ['4 times a day', 1]] as const
  const risk = (h: typeof smooth, hedgeEvery: number) =>
    money(summarise(engine.hedgeBatch({ ...h, hedgeEvery, cost: 0 }, 0, PATHS).profits).deviation)
  expect(maths).toContain(table.map(([name, every]) => `| ${name} | ${risk(smooth, every)} | ${risk(jumpy, every)} |`).join('\n'))
  expect(readme).toContain(`from ${risk(smooth, 28)} to ${risk(smooth, 1)} when the share moves smoothly`)
  expect(readme).toContain(`from ${risk(jumpy, 28)} to ${risk(jumpy, 1)}, because`)

  const prices = engine.hedgePath(jumpy, 0)
  expect(maths).toContain(`(${money(prices.tradedPrice)} paid, ${money(prices.fairPrice)} fair)`)
  const batch = engine.hedgeBatch(jumpy, 0, PATHS)
  const [calm, jumped] = [false, true].map((want) => batch.profits.filter((_, i) => batch.jumps[i]! > 0 === want)) as [number[], number[]]
  const count = (list: number[]) => list.length.toLocaleString('en-US')
  expect(maths).toContain(
    `the ${count(calm)} paths that never jumped average ${signedMoney(summarise(calm).mean)}, and the ${count(jumped)} that did average ${signedMoney(summarise(jumped).mean)}.`,
  )
  expect(readme).toContain(
    `paths that never jump average ${signedMoney(summarise(calm).mean)} and paths that do average ${signedMoney(summarise(jumped).mean)}.`,
  )
}, 30_000)
