import type { Leg, Position } from './position'

export interface Preset {
  id: string
  name: string
  /** When someone would use it, in plain English. */
  idea: string
  /** Strikes are distances from the share price, counted in steps. */
  legs: { side: Leg['side']; instrument: Leg['instrument']; steps?: number }[]
}

export const PRESETS: Preset[] = [
  {
    id: 'call',
    name: 'Call',
    idea: 'You expect the share to rise. The most you can lose is what you paid.',
    legs: [{ side: 'buy', instrument: 'call', steps: 0 }],
  },
  {
    id: 'put',
    name: 'Put',
    idea: 'You expect the share to fall. The most you can lose is what you paid.',
    legs: [{ side: 'buy', instrument: 'put', steps: 0 }],
  },
  {
    id: 'covered-call',
    name: 'Covered call',
    idea: 'You own the shares and are paid now to give up gains above the strike.',
    legs: [
      { side: 'buy', instrument: 'stock' },
      { side: 'sell', instrument: 'call', steps: 1 },
    ],
  },
  {
    id: 'protective-put',
    name: 'Protective put',
    idea: 'You own the shares and buy a put as insurance against a fall.',
    legs: [
      { side: 'buy', instrument: 'stock' },
      { side: 'buy', instrument: 'put', steps: -1 },
    ],
  },
  {
    id: 'vertical-spread',
    name: 'Vertical spread',
    idea: 'You expect a moderate rise. Selling a higher call makes the trade cheaper but caps the gain.',
    legs: [
      { side: 'buy', instrument: 'call', steps: 0 },
      { side: 'sell', instrument: 'call', steps: 2 },
    ],
  },
  {
    id: 'straddle',
    name: 'Straddle',
    idea: 'You expect a big move but do not know which way.',
    legs: [
      { side: 'buy', instrument: 'call', steps: 0 },
      { side: 'buy', instrument: 'put', steps: 0 },
    ],
  },
  {
    id: 'strangle',
    name: 'Strangle',
    idea: 'Like a straddle, but cheaper, and it needs an even bigger move.',
    legs: [
      { side: 'buy', instrument: 'call', steps: 1 },
      { side: 'buy', instrument: 'put', steps: -1 },
    ],
  },
  {
    id: 'iron-condor',
    name: 'Iron condor',
    idea: 'You expect the share to stay in a range. You are paid now, and both the gain and the loss are capped.',
    legs: [
      { side: 'buy', instrument: 'put', steps: -2 },
      { side: 'sell', instrument: 'put', steps: -1 },
      { side: 'sell', instrument: 'call', steps: 1 },
      { side: 'buy', instrument: 'call', steps: 2 },
    ],
  },
]

/** The gap between strikes: about 5% of the share price, rounded to 1, 2.5 or 5. */
export function strikeStep(spot: number): number {
  const rough = spot * 0.05
  const power = 10 ** Math.floor(Math.log10(rough))
  const size = [1, 2.5, 5, 10].reduce((a, b) => (Math.abs(b * power - rough) < Math.abs(a * power - rough) ? b : a))
  return Math.max(0.01, size * power)
}

type Market = Pick<Position, 'spot' | 'multiplier'>

export function buildLegs(preset: Preset, market: Market, vol: number): Leg[] {
  const step = strikeStep(market.spot)
  const middle = Math.max(3, Math.round(market.spot / step))
  return preset.legs.map(({ side, instrument, steps = 0 }) => ({
    side,
    instrument,
    // Enough shares to match one option contract.
    quantity: instrument === 'stock' ? market.multiplier : 1,
    strike: Number(((middle + steps) * step).toFixed(2)),
    vol,
    entry: null,
  }))
}

/** Which preset these legs match, ignoring volatility and prices paid. */
export function matchPreset(position: Position): Preset | null {
  const shape = (legs: Leg[]) =>
    legs.map((l) => [l.side, l.instrument, l.quantity, l.instrument === 'stock' ? 0 : l.strike].join())
  const current = shape(position.legs).join(';')
  return PRESETS.find((preset) => shape(buildLegs(preset, position, 0)).join(';') === current) ?? null
}

export const EXAMPLE: Position = {
  spot: 100,
  days: 45,
  rate: 4,
  dividend: 1,
  multiplier: 100,
  legs: buildLegs(PRESETS.find((p) => p.id === 'vertical-spread')!, { spot: 100, multiplier: 100 }, 25),
}
