/** Messages between the page and the engine's Web Worker. */

export type Kind = 'call' | 'put'

/** One option in the engine's units: years, and decimals for rates and vol. */
export interface Contract {
  kind: Kind
  spot: number
  strike: number
  time: number
  rate: number
  dividend: number
  vol: number
}

/** Raw partial derivatives. `lib/units.ts` turns them into everyday units. */
export interface European {
  price: number
  delta: number
  /** NaN where it does not exist: at the strike with no time or volatility. */
  gamma: number
  vega: number
  /** Per year. NaN where gamma is. */
  theta: number
  rho: number
  d1: number
  d2: number
  probability1: number
  probability2: number
}

export interface American {
  price: number
  european: number
  premium: number
  treeAmerican: number
  treeEuropean: number
  exerciseNow: boolean
  usedForwardTree: boolean
}

export interface ImpliedVol {
  vol: number
  newtonSteps: number
  bisectionSteps: number
  residual: number
  vega: number
}

export interface Requests {
  quote: {
    params: { contract: Contract; american: boolean; steps: number; spots: number[]; curveSteps: number }
    result: { european: European; american: American | null; curve: number[] }
  }
  impliedVol: {
    params: { contract: Contract; marketPrice: number }
    result: ImpliedVol
  }
}

export type RequestName = keyof Requests

export type RequestMessage = {
  [N in RequestName]: { id: number; name: N; params: Requests[N]['params'] }
}[RequestName]

export type ResponseMessage =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; code: number | null; message: string }

/** Mirrors `engine/src/error.rs`. */
export const ERROR_MESSAGES: Record<number, string> = {
  1: 'One of the inputs is not a number.',
  2: 'The share price must be above zero.',
  3: 'The strike price must be above zero.',
  4: 'Time to expiry must be between 0 and 100 years.',
  5: 'Volatility must be between 0% and 1,000%.',
  6: 'Interest rate and dividend yield must be between -100% and 100%.',
  7: 'The tree needs between 1 and 5,000 steps.',
  10: 'Enter a market price above zero.',
  11: 'This price is too low to be real. Buying at it would lock in a risk-free profit, so no volatility can explain it.',
  12: 'This price is too high to be real. No option can be worth this much, however volatile the share.',
  13: 'The option has expired, so its price says nothing about volatility.',
  14: 'This price has no time value left, so any low volatility would fit. Try a price above the minimum.',
  15: 'It would take a volatility above 1,000% to explain this price.',
}

export class EngineError extends Error {
  readonly code: number | null
  constructor(code: number | null, message: string) {
    super(message)
    this.name = 'EngineError'
    this.code = code
  }
}
