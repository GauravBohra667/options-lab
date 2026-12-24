import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { Engine } from '../engine/engine'
import type { Contract, EngineHedge } from '../engine/protocol'
import { EXAMPLE, STORIES, toEngine } from '../hedge/hedge'
import { american, hedgeProfits, prices } from './plain'
import { compare } from './measure'
import { runTask, TASKS } from './tasks'

let engine: Engine
beforeAll(async () => {
  const { instance } = await WebAssembly.instantiate(readFileSync('src/engine/engine.wasm'), {})
  engine = new Engine(instance)
})

function expectSame(a: number[], b: number[], within: number) {
  expect(a).toHaveLength(b.length)
  expect(Math.max(...a.map((value, i) => Math.abs(value - b[i]!)))).toBeLessThan(within)
}

describe('the TypeScript version gives the engine’s answers', () => {
  const contract: Contract = { kind: 'call', spot: 100, strike: 100, time: 0.5, rate: 0.03, dividend: 0.02, vol: 0.3 }

  it('on the timed tasks themselves', () => {
    for (const task of TASKS) expectSame(runTask(engine, task, 'typescript'), runTask(engine, task, 'rust'), 1e-8)
  })

  it('for prices, near and far from the strike', () => {
    const spots = Array.from({ length: 400 }, (_, i) => 1 + i * 2)
    for (const kind of ['call', 'put'] as const) {
      for (const vol of [0, 0.02, 0.3, 2]) {
        const c = { ...contract, kind, vol }
        expectSame(prices(c, spots), engine.curve(c, spots, 0), 1e-10)
      }
    }
  })

  it('for American options', () => {
    for (const kind of ['call', 'put'] as const) {
      for (const spot of [60, 100, 140]) {
        const c = { ...contract, kind, spot, rate: 0.06 }
        expect(american(c, 300)).toBeCloseTo(engine.american(c, 300).price, 9)
      }
    }
  })

  it('for every path of every hedging story without jumps', () => {
    for (const { setup } of STORIES.filter((story) => story.setup.jumpRate === 0)) {
      const hedge: EngineHedge = toEngine({ ...EXAMPLE, ...setup })
      expectSame(hedgeProfits(hedge, 40, 60), engine.hedgeBatch(hedge, 40, 60).profits, 1e-7)
    }
  })
})

describe('the comparison', () => {
  const rounds = (rust: number[], typescript: number[]) => rust.map((r, i) => ({ rust: r, typescript: typescript[i]! }))

  it('names the faster one, whichever it is', () => {
    expect(compare(rounds([1, 1, 1, 1, 9], [2, 2.2, 2, 2, 2]))).toMatchObject({ rust: 1, typescript: 2, faster: 'rust', times: 2 })
    expect(compare(rounds([3, 3, 3], [1.5, 1.5, 1.5]))).toMatchObject({ faster: 'typescript', times: 2 })
  })

  it('does not name a winner when the rounds disagree or the gap is tiny', () => {
    expect(compare(rounds([1, 3, 1, 3, 1], [2, 2, 2, 2, 2])).faster).toBeNull()
    expect(compare(rounds([1, 1, 1, 1], [1.02, 1.03, 1.02, 1.03])).faster).toBeNull()
  })
})
