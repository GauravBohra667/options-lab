import type { Contract, Kind, RawGreeks } from '../engine/protocol'

/** What the visitor types: calendar days, and percentages. */
export interface Inputs {
  kind: Kind
  style: 'european' | 'american'
  spot: number
  strike: number
  days: number
  vol: number
  rate: number
  dividend: number
}

export const DAYS_PER_YEAR = 365

export function toContract(inputs: Inputs): Contract {
  return {
    kind: inputs.kind,
    spot: inputs.spot,
    strike: inputs.strike,
    time: inputs.days / DAYS_PER_YEAR,
    rate: inputs.rate / 100,
    dividend: inputs.dividend / 100,
    vol: inputs.vol / 100,
  }
}

/** Greeks in the units traders quote. */
export interface EverydayGreeks {
  /** $ per $1 move in the share price. */
  delta: number
  /** Change in delta per $1 move. */
  gamma: number
  /** $ per 1 percentage point of volatility. */
  vega: number
  /** $ per calendar day. */
  theta: number
  /** $ per 1 percentage point of interest rate. */
  rho: number
}

export function toEverydayGreeks(raw: RawGreeks): EverydayGreeks {
  return {
    delta: raw.delta,
    gamma: raw.gamma,
    vega: raw.vega / 100,
    theta: raw.theta / DAYS_PER_YEAR,
    rho: raw.rho / 100,
  }
}
