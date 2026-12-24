import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { Engine } from './engine/engine'
import { METHODS } from './engine/protocol'
import { EXAMPLE, PATHS, toEngine } from './hedge/hedge'
import { summarise } from './hedge/stats'
import { money, number } from './lib/format'

/** Every result quoted in the README's maths is worked out again here. */
it('quotes real results in the README', async () => {
  const { instance } = await WebAssembly.instantiate(readFileSync('src/engine/engine.wasm'), {})
  const engine = new Engine(instance)
  const readme = readFileSync('README.md', 'utf8')

  const option = { kind: 'call' as const, spot: 100, strike: 105, time: 90 / 365, rate: 0.04, dividend: 0.01, vol: 0.25 }
  const last = engine.monteCarlo(option, 1, [100_000])[0]!
  const names = { plain: 'Plain', antithetic: 'Antithetic pairs', control: 'Control variate', both: 'Both' }
  const rows = METHODS.map((method) => {
    const { price, standardError } = last[method]
    const factor = (last.plain.standardError / standardError) ** 2
    return `| ${names[method]} | $${number(price, 4)} | $${number(standardError, 4)} | ${number(factor, 1)}× |`
  })
  expect(readme).toContain(rows.join('\n'))

  expect(readme).toContain(`The exact price is $${number(engine.european(option).price, 4)}.`)

  const hedge = toEngine(EXAMPLE)
  const { profits, sums } = engine.hedgeBatch(hedge, 0, PATHS)
  const { mean, standardError } = summarise(profits)
  const costs = -sums.costs / PATHS
  const { tradedPrice, fairPrice } = engine.hedgePath(hedge, 0)
  const theory = hedge.quantity * (fairPrice - tradedPrice) * Math.exp(hedge.option.rate * hedge.option.time)
  expect(readme).toContain(
    `gives an average of ${money(theory)} before costs. The 5,000 simulated paths average ${money(mean)} after ${money(costs)} of trading costs, so about ${money(mean + costs)} before them, with a standard error of ${money(standardError)}.`,
  )
  expect(Math.abs(mean + costs - theory)).toBeLessThan(2 * standardError)
})
