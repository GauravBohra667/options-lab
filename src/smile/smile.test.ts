import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Engine } from '../engine/engine'
import { type EngineQuote, FLAG } from '../engine/protocol'
import { DAYS_PER_YEAR } from '../lib/units'
import { CsvError, parseChain } from './csv'
import { ARBITRAGE, listIssues, nameOf } from './issues'
import { atTheMoney, describeShape, type Point, smilePoints } from './shape'

const { instance } = await WebAssembly.instantiate(readFileSync('src/engine/engine.wasm'), {})
const engine = new Engine(instance)
const sample = readFileSync('src/smile/synthetic-sample.csv', 'utf8')
const TODAY = '2026-12-23'

const toQuotes = (text: string): EngineQuote[] =>
  parseChain(text, TODAY).quotes.map(({ kind, strike, days, bid, ask }) => ({ kind, strike, bid, ask, time: days / DAYS_PER_YEAR }))

describe('the synthetic sample', () => {
  const quotes = toQuotes(sample)
  const checks = engine.chain({ spot: 100, rate: 0.04, dividend: 0.01 }, quotes)
  const at = (days: number, name: string) => quotes.findIndex((q) => q.time === days / DAYS_PER_YEAR && nameOf(q) === name)
  const planted: [number, string, number][] = [
    [30, '105 call', FLAG.crossed],
    [30, '87.5 put', FLAG.wide],
    [91, '110 call', FLAG.order],
    [91, '95 put', FLAG.duplicate],
    [182, '85 put', FLAG.butterfly],
    [182, '70 call', FLAG.belowMinimum],
  ]

  it('says it is synthetic on its first line', () => {
    expect(sample.split('\n')[0]).toMatch(/SYNTHETIC.*Not market data/)
  })

  it('has every planted fault, and nothing else beyond the quotes traded against them', () => {
    const faulty = new Set<number>()
    for (const [days, name, flag] of planted) {
      const i = at(days, name)
      expect(checks[i]!.flags & flag, `${days} ${name}`).toBeTruthy()
      quotes.forEach((q, j) => q.time === quotes[i]!.time && nameOf(q) === name && faulty.add(j))
    }
    checks.forEach((check, i) => {
      if (faulty.has(i) || (check.flags & ~(FLAG.noBid | FLAG.noVol)) === 0) return
      const partners = [check.orderWith, check.spreadWith, check.parityWith, ...(check.butterflyWith ?? [])]
      expect(partners.some((p) => p !== null && faulty.has(p)), `${quotes[i]!.time * 365} ${nameOf(quotes[i]!)} ${check.flags}`).toBe(true)
    })
  })

  it('gives back the smile it was made from', () => {
    let seen = 0
    checks.forEach((check, i) => {
      if (check.flags !== 0) return
      const { strike, time } = quotes[i]!
      const x = Math.log(strike / (100 * Math.exp(0.03 * time))) / Math.sqrt(time)
      const made = 0.21 - 0.09 * x + 0.11 * x * x
      expect(check.bidVol! <= made && made <= check.askVol!).toBe(true)
      seen++
    })
    expect(seen).toBeGreaterThan(55)
  })

  it('hides nothing and invents nothing: only the three mispriced options cause arbitrage alarms', () => {
    const wrong = ['110 call', '85 put', '70 call']
    const issues = listIssues(quotes, checks).filter((i) => i.kind === 'arbitrage')
    for (const issue of issues) expect(wrong.some((name) => issue.title.includes(name)), issue.title).toBe(true)
  })

  it('explains each violation once, naming the trade', () => {
    const issues = listIssues(quotes, checks)
    expect(issues.some((i) => /^110 call costs more than the (105|100|95) call$/.test(i.title))).toBe(true)
    expect(issues.filter((i) => i.title === '95 put is listed more than once')).toHaveLength(1)
    expect(new Set(issues.map((i) => `${quotes[i.quote]!.time}${i.title}`)).size).toBe(issues.length)
    // Arbitrage comes first, and every arbitrage flag is explained somewhere.
    expect(issues.findIndex((i) => i.kind === 'quote')).toBe(issues.filter((i) => i.kind === 'arbitrage').length)
    expect(issues.filter((i) => i.kind === 'arbitrage').length).toBeGreaterThan(2)
    expect(checks.filter((c) => c.flags & ARBITRAGE).length).toBeLessThan(quotes.length / 3)
  })

  it('draws one reliable point per strike and describes the shape', () => {
    const points = smilePoints(quotes, checks, 30 / DAYS_PER_YEAR, 'both')
    expect(new Set(points.map((p) => p.strike)).size).toBe(points.length)
    const middle = atTheMoney(points, 100.25)
    expect(middle).toBeCloseTo(21, 0)
    expect(describeShape(points, middle)).toMatch(/^This is a s(mile|kew)/)
  })
})

describe('describing a shape', () => {
  const make = (vols: number[]): Point[] =>
    vols.map((vol, i) => ({ quote: i, strike: 90 + i * 10, vol, low: null, high: null, trusted: true }))
  it('tells the common shapes apart', () => {
    const say = (vols: number[]) => describeShape(make(vols), vols[1]!)
    expect(say([30, 20, 30])).toContain('a smile')
    expect(say([30, 20, 18])).toContain('falling to the right')
    expect(say([18, 20, 30])).toContain('rising to the right')
    expect(say([20, 20.5, 20])).toContain('nearly flat')
    expect(say([15, 20, 15])).toContain('upside-down')
    expect(describeShape(make([20, 21]), 20)).toContain('too few')
  })
})

describe('reading CSV files', () => {
  const read = (text: string) => parseChain(text, TODAY)

  it('accepts common layouts', () => {
    const expected = [{ line: 2, kind: 'call', strike: 1000, days: 30, bid: 1.5, ask: 1.6 }]
    for (const text of [
      'type,strike,days,bid,ask\ncall,1000,30,1.50,1.60',
      '\uFEFFAsk,Bid,DTE,Strike Price,Call/Put\r\n$1.60,$1.50,30,"1,000.00",C\r\n',
      'type;strike;days;bid;ask\nCALL;1000;30;1,5;1,6\n',
      'cp\tstrike\tdte\tbid\task\nc\t1000\t30\t1.5\t1.6',
      '[QUOTE_DATE],[EXPIRE_DATE],[TYPE],[STRIKE],[BID],[ASK]\n2026-01-01,2026-01-31,call,1000,1.5,1.6',
      'type,strike,expiry,bid,ask\ncall,1000,2027-01-22,1.5,1.6',
      'type,strike,expiry,bid,ask\ncall,1000,1/22/2027,1.5,1.6',
      'type,strike,expiry,bid,ask\ncall,1000,22/01/2027,1.5,1.6',
    ]) {
      expect(read(text).quotes, text).toEqual(expected)
    }
  })

  it('reads the share price, single prices and blank bids', () => {
    expect(read('type,strike,days,last,mid,underlying\nput,90,10,3,2,101.5')).toMatchObject({ spot: 101.5, singlePrice: true, quotes: [{ bid: 2, ask: 2 }] })
    expect(read('type,strike,days,bid,ask\nput,90,10,,0.05').quotes[0]).toMatchObject({ bid: 0, ask: 0.05 })
  })

  it('skips bad rows with a reason and a line number', () => {
    const { quotes, skipped } = read(
      ['# note', 'type,strike,days,bid,ask', 'call,100,30,1,2', 'swap,100,30,1,2', 'put,abc,30,1,2', 'put,100,0,1,2', 'put,100,30,-1,2', 'put,100,30,1,', '', 'put,100,30,1e999,2', 'put,100,30,1,2'].join('\n'),
    )
    expect(quotes.map((q) => q.line)).toEqual([3, 11])
    expect(skipped.map((s) => s.line)).toEqual([4, 5, 6, 7, 8, 10])
    expect(skipped[2]!.reason).toContain('expired')
  })

  it('refuses to guess an unclear or impossible date', () => {
    const file = (...dates: string[]) => ['type,strike,expiry,bid,ask', ...dates.map((d) => `call,100,${d},1,2`)].join('\n')
    expect(() => read(file('03/04/2027'))).toThrow(/YYYY-MM-DD/)
    expect(read(file('03/04/2027', '25/04/2027')).quotes[0]!.days).toBe(101)
    expect(read(file('03/04/2027', '04/25/2027')).quotes[0]!.days).toBe(71)
    expect(() => read(file('2027-02-31'))).toThrow(CsvError)
  })

  it('explains files it cannot use', () => {
    expect(() => read('')).toThrow('empty')
    expect(() => read('type,strike,days\ncall,1,1')).toThrow('Could not find: bid and ask.')
    expect(() => read('a,b\n1,2')).toThrow(/type.*strike.*days or expiry/)
    expect(() => read('type,strike,days,bid,ask\n')).toThrow('no rows')
    expect(() => read(`type,strike,days,bid,ask\n${'call,1,1,1,1\n'.repeat(5_001)}`)).toThrow('5,001 rows')
  })
})
