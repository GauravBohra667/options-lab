/** Messages between the page and the engine's Web Worker. */
import type { Language, Task } from '../speed/tasks'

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

export type Instrument = Kind | 'stock'

/** One leg in the engine's units. Mirrors `Leg` in `engine/src/position.rs`. */
export interface EngineLeg {
  instrument: Instrument
  /** Contracts, or shares for stock. Negative when sold. */
  quantity: number
  strike: number
  vol: number
  /** Price per share when opened. Null uses the model price. */
  entry: number | null
}

export interface EnginePosition {
  spot: number
  time: number
  rate: number
  dividend: number
  multiplier: number
  legs: EngineLeg[]
}

export interface Scenario {
  spot: number
  time: number
  volShift: number
}

/** Raw derivatives of the whole position, in dollars. */
export type RawGreeks = Pick<European, 'delta' | 'gamma' | 'vega' | 'theta' | 'rho'>

export interface PositionSummary {
  /** Cash paid to open. Negative when received. */
  cost: number
  /** At expiry. Infinite when unlimited. */
  maxProfit: number
  minProfit: number
  breakEvens: number[]
  /** Share prices at expiry that make a profit. The last can end at infinity. */
  profitRanges: { from: number; to: number }[]
  entries: number[]
  /** The rest describe the scenario. */
  legValues: number[]
  profit: number
  greeks: RawGreeks
}

/** Mirrors `engine/src/merton.rs`. */
export interface Jumps {
  /** Average number a year. */
  rate: number
  /** Average size as a fraction of the price. Negative is a fall. */
  mean: number
  /** Standard deviation of the logarithm of the jump factor. */
  spread: number
}

/** One hedged option in the engine's units. Mirrors `engine/src/hedge.rs`. */
export interface EngineHedge {
  /** `vol` is the implied volatility the option is traded and hedged at. */
  option: Contract
  /** Shares covered. Negative when the option was sold. */
  quantity: number
  /** How much the share really moves, between any jumps. */
  realised: number
  jumps: Jumps
  drift: number
  steps: number
  /** Steps between hedge trades. 0 never hedges. */
  hedgeEvery: number
  /** Fraction of each share trade's value. */
  cost: number
  seed: number
}

/** Where the profit came from, in dollars. Together they add up to all of it. */
export interface ProfitParts {
  optionDelta: number
  hedgeDelta: number
  gamma: number
  theta: number
  /** Everything the share's move did in steps containing a jump. */
  jump: number
  interest: number
  dividends: number
  costs: number
  remainder: number
}

export interface HedgePath {
  trades: number
  /** The volatility this path showed. */
  realised: number
  /** Option price per share at the implied volatility, and as the share really moves. */
  tradedPrice: number
  fairPrice: number
  /** One entry for the start, then one per step. */
  spots: number[]
  shares: number[]
  profits: number[]
  /** Jumps so far. */
  jumps: number[]
  /** At expiry. */
  parts: ProfitParts
}

export interface HedgeBatch {
  /** Final profit of each path. */
  profits: number[]
  /** How many times each path jumped. */
  jumps: number[]
  /** Each part summed over the paths. */
  sums: ProfitParts
}

export interface Estimate {
  price: number
  standardError: number
}
export const METHODS = ['plain', 'antithetic', 'control', 'both'] as const
export type Method = (typeof METHODS)[number]

export interface EngineMarket {
  spot: number
  rate: number
  dividend: number
}

export interface EngineQuote {
  kind: Kind
  strike: number
  time: number
  bid: number
  ask: number
}

/** Problems with a quote, as bits. Mirrors `flag` in `engine/src/chain.rs`. */
export const FLAG = {
  crossed: 1,
  noBid: 2,
  wide: 4,
  duplicate: 8,
  belowMinimum: 16,
  aboveMaximum: 32,
  order: 64,
  spread: 128,
  butterfly: 256,
  parity: 512,
  noVol: 1024,
} as const

export interface QuoteCheck {
  /** Implied volatilities. Null where no volatility fits. */
  bidVol: number | null
  midVol: number | null
  askVol: number | null
  flags: number
  /** Positions of the other quotes in each kind of violation. */
  orderWith: number | null
  spreadWith: number | null
  butterflyWith: [number, number] | null
  parityWith: number | null
  forward: number
  /** What the quotes themselves imply. Null without a matching call and put. */
  quotedForward: number | null
}

/** A path thinned out to a few points, for drawing many at once. */
export interface CrowdPath {
  /** Position of each point along the path, from 0 to 1. */
  at: number[]
  spots: number[]
  profits: number[]
}

export interface Requests {
  monteCarlo: {
    /** Results are reported after each of these path counts. */
    params: { contract: Contract; seed: number; paths: number[] }
    result: { exact: number; steps: Record<Method, Estimate>[] }
  }
  chain: { params: { market: EngineMarket; quotes: EngineQuote[] }; result: QuoteCheck[] }
  hedgePath: {
    /** `crowd` asks for the first so many paths too, as a backdrop. */
    params: { hedge: EngineHedge; path: number; crowd: number }
    result: { path: HedgePath; crowd: CrowdPath[] }
  }
  hedgeBatch: { params: { hedge: EngineHedge; first: number; count: number }; result: HedgeBatch }
  position: {
    params: {
      position: EnginePosition
      scenario: Scenario
      spots: number[]
      heatTimes: number[]
      heatSpots: number[]
    }
    result: {
      summary: PositionSummary
      atExpiry: number[]
      inScenario: number[]
      /** One row per time, one value per heatmap price. */
      heat: number[][]
    }
  }
  /** Milliseconds taken by so many runs in a row. */
  speed: { params: { task: Task; language: Language; runs: number }; result: number }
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
  7: 'The number of steps must be between 1 and 5,000.',
  8: 'A position needs between 1 and 6 legs.',
  9: 'Quantities and the contract multiplier must be above zero.',
  10: 'Enter a market price above zero.',
  11: 'This price is too low to be real. Buying at it would lock in a risk-free profit, so no volatility can explain it.',
  12: 'This price is too high to be real. No option can be worth this much, however volatile the share.',
  13: 'The option has expired, so its price says nothing about volatility.',
  14: 'This price has no time value left, so any low volatility would fit. Try a price above the minimum.',
  15: 'It would take a volatility above 1,000% to explain this price.',
  16: 'Trading costs must be between 0% and 100%.',
  17: 'The number of paths must be even, and between 6 and 10 million.',
  18: 'Load between 1 and 5,000 quotes.',
  19: 'Jumps must average between a 95% fall and a 100% rise, and no more than 100 before expiry.',
}

export class EngineError extends Error {
  readonly code: number | null
  constructor(code: number | null, message: string) {
    super(message)
    this.name = 'EngineError'
    this.code = code
  }
}
