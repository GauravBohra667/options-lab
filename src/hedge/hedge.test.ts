import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { Engine } from '../engine/engine'
import type { ProfitParts } from '../engine/protocol'
import { explain } from './explain'
import { EXAMPLE, matchStory, OPENING_PATH, parseInputs, STORIES, toEngine } from './hedge'
import { histogram, summarise } from './stats'

let engine: Engine
beforeAll(async () => {
  const { instance } = await WebAssembly.instantiate(readFileSync('src/engine/engine.wasm'), {})
  engine = new Engine(instance)
})

const sum = (parts: ProfitParts) => Object.values(parts).reduce((total: number, part: number) => total + part, 0)
const last = (values: number[]) => values[values.length - 1]!

describe('the simulation', () => {
  it('replays any path of the batch exactly, however the batch is split', () => {
    const hedge = toEngine(EXAMPLE)
    const whole = engine.hedgeBatch(hedge, 0, 40)
    expect(engine.hedgeBatch(hedge, 25, 15).profits).toEqual(whole.profits.slice(25))
    for (const path of [0, 7, 39]) expect(last(engine.hedgePath(hedge, path).profits)).toBe(whole.profits[path])
  })

  it('draws the crowd from the same paths, first to last day', () => {
    for (const days of [1, 45, 365]) {
      const hedge = toEngine({ ...EXAMPLE, days })
      const crowd = engine.hedgeCrowd(hedge, 5)
      const { profits } = engine.hedgeBatch(hedge, 0, 5)
      expect(crowd.map((path) => last(path.profits))).toEqual(profits)
      const { spots } = engine.hedgePath(hedge, 2)
      expect(crowd[2]!.at[0]).toBe(0)
      expect(last(crowd[2]!.at)).toBe(1)
      expect(crowd[2]!.at.map((at) => spots[Math.round(at * hedge.steps)])).toEqual(crowd[2]!.spots)
      expect(crowd[2]!.at.length).toBeLessThanOrEqual(121)
    }
  })

  it('gives parts that add up to the profit', () => {
    for (const { setup } of STORIES) {
      const hedge = toEngine({ ...EXAMPLE, ...setup })
      const path = engine.hedgePath(hedge, 3)
      expect(path.spots).toHaveLength(EXAMPLE.days * 4 + 1)
      expect(sum(path.parts)).toBeCloseTo(last(path.profits), 8)
      const batch = engine.hedgeBatch(hedge, 0, 100)
      expect(sum(batch.sums)).toBeCloseTo(batch.profits.reduce((a, b) => a + b), 6)
    }
  })

  it('tells the truth in every story', () => {
    const results = Object.fromEntries(
      STORIES.map(({ name, setup }) => {
        const profits = engine.hedgeBatch(toEngine({ ...EXAMPLE, ...setup }), 0, 5_000).profits
        return [name, { profits, ...summarise(profits) }]
      }),
    )
    const get = (name: string) => results[name]!
    expect(get('Bought cheap').mean).toBeGreaterThan(100)
    expect(get('Sold high').mean).toBeGreaterThan(100)
    // Nothing but costs, which are about $15 here.
    expect(Math.abs(get('Fair price').mean)).toBeLessThan(25)
    expect(get('Eaten by costs').mean).toBeLessThan(0)
    const free = toEngine({ ...EXAMPLE, ...STORIES[3]!.setup, cost: 0 })
    expect(summarise(engine.hedgeBatch(free, 0, 5_000).profits).mean).toBeGreaterThan(50)
    expect(Math.abs(get('Hedged too rarely').mean / get('Bought cheap').mean - 1)).toBeLessThan(0.15)
    expect(get('Hedged too rarely').deviation).toBeGreaterThan(1.5 * get('Bought cheap').deviation)
    expect(get('No hedge').deviation).toBeGreaterThan(5 * get('Bought cheap').deviation)
    // The option is priced about right with the jumps counted, so there is no
    // edge. Calm paths win anyway, and the ones that jump pay for it.
    const jumpy = toEngine({ ...EXAMPLE, ...STORIES.find((s) => s.name === 'Sudden jumps')!.setup })
    const { tradedPrice, fairPrice, jumps } = engine.hedgePath(jumpy, OPENING_PATH)
    expect(Math.abs(tradedPrice - fairPrice)).toBeLessThan(0.05)
    expect(last(jumps)).toBeGreaterThan(0)
    expect(get('Sudden jumps').winners).toBeGreaterThan(0.6)
    const counts = engine.hedgeBatch(jumpy, 0, 5_000).jumps
    const mean = (jumped: boolean) => summarise(get('Sudden jumps').profits.filter((_, i) => counts[i]! > 0 === jumped)).mean
    expect(mean(false)).toBeGreaterThan(100)
    expect(mean(true)).toBeLessThan(-200)
    expect(counts.filter((n) => n === 0).length / 5_000).toBeCloseTo(Math.exp((-4 * 45) / 365), 1)
    // Hedging four times a day instead of daily leaves almost all the risk.
    const often = summarise(engine.hedgeBatch({ ...jumpy, hedgeEvery: 1 }, 0, 5_000).profits)
    expect(often.deviation).toBeGreaterThan(0.9 * get('Sudden jumps').deviation)
    // The opening path is an ordinary one, not a lucky one.
    const opening = get('Bought cheap')
    const rank = opening.profits.filter((p) => p < opening.profits[OPENING_PATH]!).length / 5_000
    expect(rank).toBeGreaterThan(0.4)
    expect(rank).toBeLessThan(0.65)
  })
})

describe('statistics', () => {
  it('summarises a hand-worked example', () => {
    const stats = summarise([3, -1, 5, 1])
    expect(stats).toMatchObject({ mean: 2, winners: 0.75, best: 2, worst: 1, typical: 0, fifthPercentile: -1 })
    expect(stats.deviation).toBeCloseTo(Math.sqrt(20 / 3), 12)
    expect(stats.standardError).toBeCloseTo(Math.sqrt(20 / 3) / 2, 12)
  })

  it('counts everything once and never mixes profit with loss', () => {
    const mostlyWins = [...Array.from({ length: 1_000 }, (_, i) => i / 10), -0.5]
    const mostlyLosses = mostlyWins.map((p) => -p - 0.01)
    const same = new Array<number>(50).fill(-299.5337)
    for (const profits of [mostlyWins, mostlyLosses, same, [0], [-1e6, 1e6]]) {
      const bars = histogram(profits, 30)
      expect(bars.reduce((total, bar) => total + bar.count, 0)).toBe(profits.length)
      const lossBars = bars.filter((bar) => bar.from < 0)
      expect(lossBars.every((bar) => bar.to <= 0)).toBe(true)
      expect(lossBars.reduce((total, bar) => total + bar.count, 0)).toBe(profits.filter((p) => p < 0).length)
      expect(bars.length).toBeLessThan(70)
    }
  })
})

describe('the explanation', () => {
  const none: ProfitParts = { optionDelta: 0, hedgeDelta: 0, gamma: 0, theta: 0, jump: 0, interest: 0, dividends: 0, costs: 0, remainder: 0 }
  const say = (inputs: Partial<typeof EXAMPLE>, parts: Partial<ProfitParts>, realised = 0.32, jumps = 0) => {
    const all = { ...none, ...parts }
    return explain({ ...EXAMPLE, ...inputs }, { parts: all, profit: sum(all), realised, trades: 46, jumps })
  }

  it('names the part that mattered most', () => {
    expect(say({}, { gamma: 300, theta: -120 }).headline).toBe(
      'You made money mainly because the share’s swings earned more than the passing of time cost.',
    )
    expect(say({ side: 'sell' }, { gamma: -300, theta: 120 }).headline).toMatch(/lost.*swings cost more than the passing of time paid/)
    expect(say({}, { gamma: 100, theta: -90, costs: -40 }).headline).toMatch(/lost.*trading costs/)
    expect(say({}, { gamma: 100, theta: -90, optionDelta: 400, hedgeDelta: -500 }).headline).toMatch(/lost.*against you between hedges/)
    expect(say({ frequency: 'never' }, { optionDelta: 400, theta: -90 }).headline).toMatch(/made.*went your way.*no hedge/)
    expect(say({}, {}).headline).toBe('This path ended level.')
  })

  it('blames a jump by name, and never hides behind the strike when one paid', () => {
    const seller = { ...STORIES.find((s) => s.name === 'Sudden jumps')!.setup }
    const bad = say(seller, { gamma: -80, theta: 210, jump: -500 }, 0.45, 1)
    expect(bad.headline).toBe('You lost money mainly because the share jumped once, faster than any hedge could follow.')
    expect(bad.details[0]).toContain('showed 45% on this path, jumps included, more than the price allowed for.')
    expect(bad.details[1]).toContain('came to \u2212$500.00, because the hedge was set for the price before the jump.')
    expect(say(seller, { gamma: -80, theta: 210 }, 0.2).details.join(' ')).not.toContain('jump')
    const buyer = say({ jumpRate: 4 }, { gamma: 20, theta: -120, jump: 500 }, 0.45, 2)
    expect(buyer.headline).toContain('You made money mainly because the share jumped twice')
    expect(buyer.details[0]).not.toContain('did not carry through')
  })

  it('says so when more movement did not help the buyer', () => {
    expect(say({}, { gamma: 50, theta: -120 }, 0.32).details[0]).toContain('did not carry through')
    expect(say({}, { gamma: 300, theta: -120 }, 0.32).details[0]).not.toContain('did not carry through')
  })

  it('uses the real numbers', () => {
    const { details } = say({}, { gamma: 300, theta: -120, interest: 5, costs: -20.07 })
    expect(details.join(' ')).toContain('+$300.00')
    expect(details.join(' ')).toContain('Together: +$185.00')
    expect(details.join(' ')).toContain('46 share trades cost $20.07.')
  })
})

describe('saved inputs', () => {
  it('come back unless damaged or out of range', () => {
    expect(parseInputs(JSON.stringify(EXAMPLE))).toEqual(EXAMPLE)
    // Saved by a version without jumps. JSON leaves out undefined values.
    const older = { ...EXAMPLE, days: 60, jumpRate: undefined, jumpSize: undefined, jumpSpread: undefined }
    expect(parseInputs(JSON.stringify(older))).toEqual({ ...EXAMPLE, days: 60 })
    expect(parseInputs(JSON.stringify({ ...EXAMPLE, jumpSize: -95 }))).toBeNull()
    for (const bad of [null, '', '{', '3', JSON.stringify({ ...EXAMPLE, days: 4000 }), JSON.stringify({ ...EXAMPLE, days: 2.5 }), JSON.stringify({ ...EXAMPLE, frequency: 'toString' })]) {
      expect(parseInputs(bad)).toBeNull()
    }
  })
  it('match their story until something it sets is changed', () => {
    expect(matchStory(EXAMPLE)?.name).toBe('Bought cheap')
    expect(matchStory({ ...EXAMPLE, kind: 'put', days: 10 })?.name).toBe('Bought cheap')
    expect(matchStory({ ...EXAMPLE, cost: 0.06 })).toBeUndefined()
  })
})
