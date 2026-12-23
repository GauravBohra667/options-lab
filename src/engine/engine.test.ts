// Runs the compiled WebAssembly through the same wrapper the app uses, so a
// mistake at the boundary (order, units, memory) shows up here.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Engine } from './engine'
import { type Contract, EngineError } from './protocol'

const bytes = readFileSync(new URL('./engine.wasm', import.meta.url))
const { instance } = await WebAssembly.instantiate(bytes, {})
const engine = new Engine(instance)

// Hull's textbook example.
const hull: Contract = { kind: 'call', spot: 42, strike: 40, time: 0.5, rate: 0.1, dividend: 0, vol: 0.2 }

describe('engine in WebAssembly', () => {
  it('matches the textbook', () => {
    const call = engine.european(hull)
    expect(call.price).toBeCloseTo(4.76, 2)
    expect(call.d1).toBeCloseTo(0.7693, 4)
    expect(call.d2).toBeCloseTo(0.6278, 4)
    expect(call.probability1).toBeCloseTo(0.7791, 4)
    expect(call.probability2).toBeCloseTo(0.7349, 4)
    expect(engine.european({ ...hull, kind: 'put' }).price).toBeCloseTo(0.81, 2)
  })

  it('matches every independent reference value', () => {
    const text = readFileSync(new URL('../../engine/tests/reference_values.csv', import.meta.url), 'utf8')
    const rows = text.trim().split('\n').slice(1)
    expect(rows).toHaveLength(270)
    for (const row of rows) {
      const [kind, ...rest] = row.split(',')
      const v = rest.map(Number) as [number, number, number, number, number, number, number, ...number[]]
      const e = engine.european({
        kind: kind as 'call' | 'put',
        spot: v[0],
        strike: v[1],
        time: v[2],
        rate: v[3],
        dividend: v[4],
        vol: v[5],
      })
      const actual = [e.price, e.delta, e.gamma, e.vega, e.theta, e.rho]
      actual.forEach((value, i) => {
        const expected = v[6 + i]!
        expect(Math.abs(value - expected), row).toBeLessThanOrEqual(1e-12 * Math.max(1, Math.abs(expected)))
      })
    }
  })

  it('prices early exercise', () => {
    // Longstaff and Schwartz (2001): 4.478 American, 3.844 European.
    const put: Contract = { kind: 'put', spot: 36, strike: 40, time: 1, rate: 0.06, dividend: 0, vol: 0.2 }
    const result = engine.american(put, 1000)
    expect(Math.abs(result.price - 4.478)).toBeLessThan(0.011)
    expect(result.european).toBeCloseTo(3.844, 3)
    expect(result.premium).toBeCloseTo(result.price - result.european, 12)
    expect(result.exerciseNow).toBe(false)
  })

  it('solves implied volatility and explains failures', () => {
    expect(engine.impliedVol(hull, engine.european(hull).price).vol).toBeCloseTo(0.2, 10)
    expect(() => engine.impliedVol(hull, 42)).toThrow(EngineError)
    expect(() => engine.impliedVol(hull, 1)).toThrow(/too low/)
    expect(() => engine.european({ ...hull, spot: -1 })).toThrow(/share price/)
  })

  it('draws a curve that agrees with single prices', () => {
    const spots = Array.from({ length: 50 }, (_, i) => 20 + i)
    engine.curve(hull, spots, 0).forEach((value, i) => {
      expect(value).toBe(engine.european({ ...hull, spot: spots[i]! }).price)
    })
    const [american] = engine.curve({ ...hull, kind: 'put' }, [38], 200)
    expect(american).toBe(engine.american({ ...hull, kind: 'put', spot: 38 }, 200).price)
  })

  it('does not leak memory', () => {
    const memory = (instance.exports as { memory: WebAssembly.Memory }).memory
    const spots = Array.from({ length: 1000 }, (_, i) => i + 1)
    for (let i = 0; i < 50; i++) engine.curve(hull, spots, 0)
    const before = memory.buffer.byteLength
    for (let i = 0; i < 2000; i++) {
      engine.curve(hull, spots, 0)
      expect(() => engine.impliedVol(hull, 1)).toThrow()
    }
    expect(memory.buffer.byteLength).toBe(before)
  })
})
