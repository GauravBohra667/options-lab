import { describe, expect, it } from 'vitest'
import { days, money, number, percent, portion } from './format'
import { niceTicks } from './ticks'
import { toContract, toEverydayGreeks } from './units'

describe('formatting', () => {
  it('shows money, including tiny and negative amounts', () => {
    expect(money(1234.5)).toBe('$1,234.50')
    expect(money(0)).toBe('$0.00')
    expect(money(-2.5)).toBe('\u2212$2.50')
    expect(money(0.0042)).toBe('$0.0042')
    expect(money(0.000031)).toBe('$0.000031')
    expect(money(1e-12)).toBe('under $0.000001')
  })
  it('never shows minus zero, and names undefined values', () => {
    expect(number(-0.00001, 3)).toBe('0.000')
    expect(number(-0.5, 3)).toBe('\u22120.500')
    expect(number(NaN, 3)).toBe('Undefined')
    expect(number(Infinity, 3)).toBe('\u221e')
    expect(percent(12.345, 2)).toBe('12.35%')
    expect(days(1)).toBe('1 day')
    expect(days(90)).toBe('90 days')
  })
})

describe('shares of many results', () => {
  it('claims all or nothing only when it is exact', () => {
    expect(portion(1)).toBe('100%')
    expect(portion(0.9998)).toBe('99.9%')
    expect(portion(0.0001)).toBe('0.1%')
    expect(portion(0)).toBe('0%')
    expect(portion(0.338)).toBe('33.8%')
  })
})

describe('units', () => {
  it('converts what people type into engine units', () => {
    const contract = toContract({ kind: 'put', style: 'american', spot: 1, strike: 2, days: 73, vol: 25, rate: 4, dividend: 1 })
    expect(contract).toEqual({ kind: 'put', spot: 1, strike: 2, time: 0.2, rate: 0.04, dividend: 0.01, vol: 0.25 })
  })
  it('converts raw Greeks into everyday units', () => {
    const raw = { price: 0, delta: 0.5, gamma: 0.02, vega: 20, theta: -7.3, rho: 12, d1: 0, d2: 0, probability1: 0, probability2: 0 }
    const result = toEverydayGreeks(raw)
    expect(result).toMatchObject({ delta: 0.5, gamma: 0.02, vega: 0.2, rho: 0.12 })
    expect(result.theta).toBeCloseTo(-0.02, 12)
  })
})

describe('axis ticks', () => {
  it('are round and stay in range', () => {
    expect(niceTicks(0, 10, 5)).toEqual([0, 2, 4, 6, 8, 10])
    expect(niceTicks(43, 157, 6)).toEqual([60, 80, 100, 120, 140])
    expect(niceTicks(0, 0.03, 4)).toEqual([0, 0.01, 0.02, 0.03])
    expect(niceTicks(5, 5, 4)).toEqual([5])
  })
})
