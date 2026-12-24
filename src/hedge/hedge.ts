import type { EngineHedge, Kind } from '../engine/protocol'
import { DAYS_PER_YEAR } from '../lib/units'

/** How often to hedge, in quarter-day steps. */
export const FREQUENCIES = {
  quarter: { label: '4 times a day', steps: 1 },
  day: { label: 'Once a day', steps: 4 },
  two: { label: 'Every 2 days', steps: 8 },
  week: { label: 'Once a week', steps: 28 },
  start: { label: 'Only at the start', steps: 1_000_000 },
  never: { label: 'Never', steps: 0 },
} as const
export type Frequency = keyof typeof FREQUENCIES

/** What the visitor types: calendar days, and percentages. */
export interface Inputs {
  side: 'buy' | 'sell'
  kind: Kind
  implied: number
  /** Between any jumps. */
  realised: number
  /** Average number a year. 0 turns jumps off. */
  jumpRate: number
  /** Average size in percent. Negative is a fall. */
  jumpSize: number
  /** How much sizes vary, in percent. */
  jumpSpread: number
  frequency: Frequency
  cost: number
  spot: number
  strike: number
  days: number
  rate: number
  dividend: number
  drift: number
  covered: number
}

export const LIMITS = {
  implied: { min: 1, max: 300 },
  realised: { min: 0, max: 300 },
  jumpRate: { min: 0, max: 50 },
  jumpSize: { min: -90, max: 50 },
  jumpSpread: { min: 0, max: 50 },
  cost: { min: 0, max: 10 },
  spot: { min: 0.01, max: 1_000_000 },
  strike: { min: 0.01, max: 1_000_000 },
  days: { min: 1, max: 365 },
  rate: { min: -20, max: 100 },
  dividend: { min: 0, max: 100 },
  drift: { min: -100, max: 100 },
  covered: { min: 1, max: 1_000_000 },
}

export const STEPS_PER_DAY = 4
export const PATHS = 5_000
/** Fixed, so the same inputs always show the same 5,000 paths. */
const SEED = 2026
/** Close to the typical result in every hedged story, so it opens on a fair example. */
export const OPENING_PATH = 76

export const EXAMPLE: Inputs = {
  side: 'buy',
  kind: 'call',
  implied: 20,
  realised: 32,
  jumpRate: 0,
  jumpSize: -12,
  jumpSpread: 4,
  frequency: 'day',
  cost: 0.05,
  spot: 100,
  strike: 100,
  days: 45,
  rate: 4,
  dividend: 1,
  drift: 4,
  covered: 100,
}

export function toEngine(inputs: Inputs): EngineHedge {
  return {
    option: {
      kind: inputs.kind,
      spot: inputs.spot,
      strike: inputs.strike,
      time: inputs.days / DAYS_PER_YEAR,
      rate: inputs.rate / 100,
      dividend: inputs.dividend / 100,
      vol: inputs.implied / 100,
    },
    quantity: inputs.side === 'buy' ? inputs.covered : -inputs.covered,
    realised: inputs.realised / 100,
    jumps: { rate: inputs.jumpRate, mean: inputs.jumpSize / 100, spread: inputs.jumpSpread / 100 },
    drift: inputs.drift / 100,
    steps: inputs.days * STEPS_PER_DAY,
    hedgeEvery: FREQUENCIES[inputs.frequency].steps,
    cost: inputs.cost / 100,
    seed: SEED,
  }
}

type Setup = Pick<Inputs, 'side' | 'implied' | 'realised' | 'jumpRate' | 'frequency' | 'cost'> &
  Partial<Pick<Inputs, 'jumpSize' | 'jumpSpread'>>

export interface Story {
  name: string
  idea: string
  setup: Setup
}

/** Each one teaches a single lesson. They leave the option and market alone. */
export const STORIES: Story[] = [
  {
    name: 'Bought cheap',
    idea: 'You buy an option priced for small moves, and the share moves a lot. Hedging turns those moves into profit, up or down.',
    setup: { side: 'buy', implied: 20, realised: 32, jumpRate: 0, frequency: 'day', cost: 0.05 },
  },
  {
    name: 'Sold high',
    idea: 'You sell an option priced for big moves, and the share stays calmer. You keep most of what the buyer overpaid.',
    setup: { side: 'sell', implied: 32, realised: 20, jumpRate: 0, frequency: 'day', cost: 0.05 },
  },
  {
    name: 'Fair price',
    idea: 'The option was priced exactly right. With no edge, only luck and trading costs are left.',
    setup: { side: 'buy', implied: 25, realised: 25, jumpRate: 0, frequency: 'day', cost: 0.05 },
  },
  {
    name: 'Eaten by costs',
    idea: 'You have an edge, but expensive trades four times a day hand it all to costs. Try hedging less often.',
    setup: { side: 'buy', implied: 20, realised: 25, jumpRate: 0, frequency: 'quarter', cost: 0.3 },
  },
  {
    name: 'Hedged too rarely',
    idea: 'The same edge as Bought cheap, but hedged weekly. The average barely changes, while luck plays a far bigger part.',
    setup: { side: 'buy', implied: 20, realised: 32, jumpRate: 0, frequency: 'week', cost: 0.05 },
  },
  {
    name: 'No hedge',
    idea: 'Without shares to cancel it out, the result is mostly a bet on which way the share goes.',
    setup: { side: 'buy', implied: 20, realised: 32, jumpRate: 0, frequency: 'never', cost: 0.05 },
  },
  {
    name: 'Sudden jumps',
    idea: 'Like Sold high, but the share can drop in an instant. Most paths still win, and hedging more often cannot save the rest.',
    setup: { side: 'sell', implied: 32, realised: 20, jumpRate: 4, jumpSize: -12, jumpSpread: 4, frequency: 'day', cost: 0.05 },
  },
]

export const matchStory = (inputs: Inputs) =>
  STORIES.find(({ setup }) => Object.entries(setup).every(([key, value]) => inputs[key as keyof Setup] === value))

/** Saved inputs, if every one is present and in range. */
export function parseInputs(text: string | null): Inputs | null {
  let saved: Partial<Inputs> | null
  try {
    saved = JSON.parse(text ?? 'null') as Partial<Inputs> | null
  } catch {
    return null
  }
  if (saved === null || typeof saved !== 'object') return null
  // Inputs saved before jumps existed are still good.
  const { jumpRate, jumpSize, jumpSpread } = EXAMPLE
  saved = { jumpRate, jumpSize, jumpSpread, ...saved }
  const numbersFit = Object.entries(LIMITS).every(([key, { min, max }]) => {
    const value = saved[key as keyof typeof LIMITS]
    return typeof value === 'number' && value >= min && value <= max
  })
  const choicesFit =
    (saved.side === 'buy' || saved.side === 'sell') &&
    (saved.kind === 'call' || saved.kind === 'put') &&
    Object.keys(FREQUENCIES).includes(saved.frequency ?? '')
  const whole = Number.isInteger(saved.days) && Number.isInteger(saved.covered)
  return numbersFit && choicesFit && whole ? (saved as Inputs) : null
}
