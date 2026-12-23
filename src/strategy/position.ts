import type { EnginePosition, Instrument } from '../engine/protocol'
import { DAYS_PER_YEAR } from '../lib/units'

export const MAX_LEGS = 6

export interface Leg {
  side: 'buy' | 'sell'
  instrument: Instrument
  /** Contracts, or shares for stock. Always a whole number above zero. */
  quantity: number
  strike: number
  /** Percent. */
  vol: number
  /** Price per share. Null follows the model price. */
  entry: number | null
}

/** A position in the units people type. */
export interface Position {
  spot: number
  days: number
  rate: number
  dividend: number
  multiplier: number
  legs: Leg[]
}

/** The limits for each input, shared by the form and by links. */
export const LIMITS = {
  spot: { min: 0.01, max: 1_000_000 },
  days: { min: 0, max: 3650 },
  rate: { min: -20, max: 100 },
  dividend: { min: 0, max: 100 },
  multiplier: { min: 1, max: 100_000 },
  quantity: { min: 1, max: 100_000 },
  strike: { min: 0.01, max: 1_000_000 },
  vol: { min: 0, max: 1000 },
  entry: { min: 0, max: 1_000_000 },
} as const

export function toEngine(p: Position): EnginePosition {
  return {
    spot: p.spot,
    time: p.days / DAYS_PER_YEAR,
    rate: p.rate / 100,
    dividend: p.dividend / 100,
    multiplier: p.multiplier,
    legs: p.legs.map((leg) => ({
      instrument: leg.instrument,
      quantity: leg.side === 'buy' ? leg.quantity : -leg.quantity,
      strike: leg.instrument === 'stock' ? 0 : leg.strike,
      vol: leg.instrument === 'stock' ? 0 : leg.vol / 100,
      entry: leg.entry,
    })),
  }
}

export function describeLeg(leg: Leg): string {
  const verb = leg.side === 'buy' ? 'Buy' : 'Sell'
  return leg.instrument === 'stock'
    ? `${verb} ${leg.quantity} ${leg.quantity === 1 ? 'share' : 'shares'}`
    : `${verb} ${leg.quantity} ${leg.strike} ${leg.instrument}`
}
