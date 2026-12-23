import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Engine } from '../engine/engine'
import { shortMoney, signedMoney } from '../lib/format'
import { type Position, toEngine } from './position'
import { buildLegs, EXAMPLE, matchPreset, PRESETS, strikeStep } from './presets'
import { decodePosition, encodePosition } from './share'

const bytes = readFileSync(new URL('../engine/engine.wasm', import.meta.url))
const engine = new Engine((await WebAssembly.instantiate(bytes, {})).instance)
const now = (p: Position) => ({ spot: p.spot, time: p.days / 365, volShift: 0 })
const preset = (id: string) => PRESETS.find((p) => p.id === id)!

describe('share links', () => {
  it('round-trip every preset and unusual values', () => {
    for (const p of PRESETS) {
      const position = { ...EXAMPLE, legs: buildLegs(p, EXAMPLE, 25) }
      const back = decodePosition(encodePosition(position))!
      expect(engine.positionSummary(toEngine(back), now(back))).toEqual(
        engine.positionSummary(toEngine(position), now(position)),
      )
    }
    const odd: Position = {
      spot: 0.5, days: 12.5, rate: -0.75, dividend: 0, multiplier: 1,
      legs: [
        { side: 'sell', instrument: 'put', quantity: 12, strike: 0.45, vol: 80.5, entry: 0 },
        { side: 'buy', instrument: 'call', quantity: 1, strike: 1.25, vol: 0, entry: 3.2138 },
      ],
    }
    expect(decodePosition(encodePosition(odd))).toEqual(odd)
  })

  it('reject damaged or hostile links', () => {
    const good = encodePosition(EXAMPLE)
    expect(decodePosition(good)).toEqual(EXAMPLE)
    for (const bad of [
      '', 'hello', good.slice(0, -4), good.replace('s=100', 's=-100'), good.replace('s=100', 's=1e999'),
      good.replace('s=100', 's=NaN'), good.replace('m=100', 'm=0'), good.replace('m=100', 'm=1.5'),
      good.replace('b1c', 'b0c'), good.replace('b1c', 'x1c'), good.replace('v25', 'v99999'),
      good + ',' + 'b1c100v25,'.repeat(6) + 'b1c100v25', good + '<script>',
    ]) {
      expect(decodePosition(bad), bad).toBeNull()
    }
  })
})

describe('presets', () => {
  it('are recognised, and an edit makes them custom', () => {
    for (const p of PRESETS) {
      const position = { ...EXAMPLE, legs: buildLegs(p, EXAMPLE, 40) }
      expect(matchPreset(position)?.id).toBe(p.id)
      expect(matchPreset({ ...position, legs: [{ ...position.legs[0]!, quantity: 7 }] })).toBeNull()
    }
  })

  it('use sensible strikes at any share price', () => {
    expect([100, 42, 7, 0.5, 5000].map(strikeStep)).toEqual([5, 2.5, 0.25, 0.025, 250])
    for (const spot of [0.05, 0.5, 7, 42, 137, 5000, 900_000]) {
      const strikes = buildLegs(preset('iron-condor'), { spot, multiplier: 100 }, 25).map((l) => l.strike)
      expect(strikes.every((k, i) => k >= 0.01 && (i === 0 || k > strikes[i - 1]!)), `${spot}: ${strikes}`).toBe(true)
    }
  })

  it('have the limits theory says they should', () => {
    const limits = Object.fromEntries(
      PRESETS.map((p) => {
        const position = { ...EXAMPLE, legs: buildLegs(p, EXAMPLE, 25) }
        const s = engine.positionSummary(toEngine(position), now(position))
        expect(s.profit).toBe(0)
        return [p.id, [s.maxProfit === Infinity, s.minProfit === -Infinity, s.breakEvens.length]]
      }),
    )
    expect(limits).toEqual({
      call: [true, false, 1], put: [false, false, 1], 'covered-call': [false, false, 1],
      'protective-put': [true, false, 1], 'vertical-spread': [false, false, 1],
      straddle: [true, false, 2], strangle: [true, false, 2], 'iron-condor': [false, false, 2],
    })
  })
})

describe('position results across the WebAssembly boundary', () => {
  it('match a spread worked out by hand', () => {
    // Hull's bull spread: 30 call at 3, sold 35 call at 1.
    const spread = toEngine({
      spot: 31, days: 90, rate: 5, dividend: 0, multiplier: 100,
      legs: [
        { side: 'buy', instrument: 'call', quantity: 1, strike: 30, vol: 30, entry: 3 },
        { side: 'sell', instrument: 'call', quantity: 1, strike: 35, vol: 25, entry: 1 },
      ],
    })
    const s = engine.positionSummary(spread, { spot: 34, time: 0, volShift: 0 })
    expect(s).toMatchObject({ cost: 200, maxProfit: 300, minProfit: -200, breakEvens: [32], entries: [3, 1], legValues: [4, 0], profit: 200 })
    expect(s.profitRanges).toEqual([{ from: 32, to: Infinity }])
    expect(s.greeks.delta).toBe(100)
    expect(engine.positionGrid(spread, [0], [25, 32, 40], 0)).toEqual([[-200, 0, 300]])
  })

  it('agree between the grid, the summary and single option prices', () => {
    const p = toEngine({ ...EXAMPLE, legs: buildLegs(preset('covered-call'), EXAMPLE, 25) })
    const grid = engine.positionGrid(p, [0.1, 0.05], [90, 104], 0.1)
    const s = engine.positionSummary(p, { spot: 104, time: 0.05, volShift: 0.1 })
    expect(grid[1]![1]).toBe(s.profit)
    const call = { kind: 'call', spot: 104, strike: 105, time: 0.05, rate: 0.04, dividend: 0.01, vol: 0.35 } as const
    expect(s.legValues).toEqual([104, engine.european(call).price])
    expect(s.greeks.delta).toBeCloseTo(100 - 100 * engine.european(call).delta, 10)
  })
})

describe('signed money', () => {
  it('always shows direction without colour', () => {
    expect([signedMoney(12), signedMoney(-3.5), signedMoney(0)]).toEqual(['+$12.00', '\u2212$3.50', '$0.00'])
    expect([85.4, -1234, 12_345, 0.004, -3.25, 0].map((v) => shortMoney(v))).toEqual([
      '+$85', '\u2212$1,234', '+$12.3K', '$0', '\u2212$3.3', '$0',
    ])
  })
})
