import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { Engine } from '../engine/engine'
import { type Contract, METHODS } from '../engine/protocol'
import { checkpoints } from './MonteCarloCard'

const { instance } = await WebAssembly.instantiate(readFileSync('src/engine/engine.wasm'), {})
const engine = new Engine(instance)
const contract: Contract = { kind: 'call', spot: 100, strike: 105, time: 90 / 365, rate: 0.04, dividend: 0.01, vol: 0.25 }

it('reports at valid, increasing path counts', () => {
  for (const total of [1_000, 10_000, 100_000, 1_000_000]) {
    const counts = checkpoints(total)
    expect(counts[0]).toBe(100)
    expect(counts[counts.length - 1]).toBe(total)
    expect(counts.every((n, i) => n % 2 === 0 && (i === 0 || n > counts[i - 1]!))).toBe(true)
  }
})

it('puts each method in its own column, near the exact price', () => {
  const exact = engine.european(contract).price
  const last = engine.monteCarlo(contract, 1, checkpoints(100_000)).at(-1)!
  for (const method of METHODS) {
    expect(Math.abs(last[method].price - exact)).toBeLessThan(4.5 * last[method].standardError)
  }
  expect(last.antithetic.standardError).toBeLessThan(last.plain.standardError)
  expect(last.both.standardError).toBeLessThan(last.antithetic.standardError)
  expect(engine.monteCarlo(contract, 1, [1_000])).toEqual(engine.monteCarlo(contract, 1, [1_000]))
  expect(engine.monteCarlo(contract, 2, [1_000])).not.toEqual(engine.monteCarlo(contract, 1, [1_000]))
})
