/**
 * Calls the compiled Rust engine. Inputs and outputs are blocks of numbers
 * whose layouts are documented beside each function in `engine/src/ffi.rs`.
 */
import {
  type American,
  type Contract,
  type CrowdPath,
  ERROR_MESSAGES,
  EngineError,
  type EngineHedge,
  type EngineMarket,
  type EnginePosition,
  type EngineQuote,
  type Estimate,
  type European,
  type HedgeBatch,
  type HedgePath,
  type ImpliedVol,
  type Method,
  type PositionSummary,
  type ProfitParts,
  type QuoteCheck,
  type Scenario,
} from './protocol'

type Call = (input: number, output: number, count?: number) => number

interface Exports {
  memory: WebAssembly.Memory
  alloc_f64(length: number): number
  free_f64(pointer: number, length: number): void
  european: Call
  american: Call
  solve_vol: Call
  price_curve: Call
  position_summary: Call
  position_grid: Call
  hedge_path: Call
  hedge_batch: Call
  monte_carlo: Call
  check_chain: Call
}

type CallName = Exclude<keyof Exports, 'memory' | 'alloc_f64' | 'free_f64'>

const pack = (c: Contract) => [c.kind === 'call' ? 0 : 1, c.spot, c.strike, c.time, c.rate, c.dividend, c.vol]

const MAX_LEGS = 6
const MAX_EDGES = MAX_LEGS + 2
const INSTRUMENTS = { call: 0, put: 1, stock: 2 }

function packPosition(p: EnginePosition): number[] {
  const legs = p.legs
    .slice(0, MAX_LEGS)
    .flatMap((leg) => [INSTRUMENTS[leg.instrument], leg.quantity, leg.strike, leg.vol, leg.entry ?? NaN])
  const unused = new Array<number>(MAX_LEGS * 5 - legs.length).fill(0)
  return [p.spot, p.time, p.rate, p.dividend, p.multiplier, p.legs.length, ...legs, ...unused]
}

const packHedge = (h: EngineHedge, path: number) => [
  ...pack(h.option), h.quantity, h.realised, h.drift, h.steps, h.hedgeEvery, h.cost,
  h.jumps.rate, h.jumps.mean, h.jumps.spread, h.seed, path,
]

const PART_COUNT = 9
const ROW = 4 + PART_COUNT

function unpackParts(values: number[]): ProfitParts {
  const [optionDelta, hedgeDelta, gamma, theta, jump, interest, dividends, costs, remainder] = values as [
    number, number, number, number, number, number, number, number, number,
  ]
  return { optionDelta, hedgeDelta, gamma, theta, jump, interest, dividends, costs, remainder }
}

export class Engine {
  private readonly wasm: Exports

  constructor(instance: WebAssembly.Instance) {
    this.wasm = instance.exports as unknown as Exports
  }

  private run(name: CallName, input: number[], outputLength: number) {
    const { wasm } = this
    const inPointer = wasm.alloc_f64(input.length)
    const outPointer = wasm.alloc_f64(outputLength)
    try {
      // Allocating can move the memory, so take views only afterwards.
      new Float64Array(wasm.memory.buffer, inPointer, input.length).set(input)
      const code = wasm[name](inPointer, outPointer, outputLength)
      if (code !== 0) throw new EngineError(code, ERROR_MESSAGES[code] ?? `Engine error ${code}.`)
      return Array.from(new Float64Array(wasm.memory.buffer, outPointer, outputLength))
    } finally {
      wasm.free_f64(inPointer, input.length)
      wasm.free_f64(outPointer, outputLength)
    }
  }

  european(contract: Contract): European {
    const [price, delta, gamma, vega, theta, rho, d1, d2, probability1, probability2] = this.run(
      'european',
      pack(contract),
      10,
    ) as [number, number, number, number, number, number, number, number, number, number]
    return { price, delta, gamma, vega, theta, rho, d1, d2, probability1, probability2 }
  }

  american(contract: Contract, steps: number): American {
    const [price, european, premium, treeAmerican, treeEuropean, now, forward] = this.run(
      'american',
      [...pack(contract), steps],
      7,
    ) as [number, number, number, number, number, number, number]
    return { price, european, premium, treeAmerican, treeEuropean, exerciseNow: now === 1, usedForwardTree: forward === 1 }
  }

  impliedVol(contract: Contract, marketPrice: number): ImpliedVol {
    const [vol, newtonSteps, bisectionSteps, residual, vega] = this.run(
      'solve_vol',
      [...pack(contract), marketPrice],
      5,
    ) as [number, number, number, number, number]
    return { vol, newtonSteps, bisectionSteps, residual, vega }
  }

  /** Values across many share prices. Zero steps means European. */
  curve(contract: Contract, spots: number[], steps: number): number[] {
    return this.run('price_curve', [...pack(contract), steps, ...spots], spots.length)
  }

  positionSummary(position: EnginePosition, scenario: Scenario): PositionSummary {
    const output = this.run(
      'position_summary',
      [...packPosition(position), scenario.spot, scenario.time, scenario.volShift],
      5 + 2 * MAX_LEGS + 3 * MAX_EDGES + 6,
    )
    let next = 0
    const take = (size: number, used = size) => {
      const block = output.slice(next, next + used)
      next += size
      return block
    }
    const [cost, maxProfit, minProfit, breakEvenCount, rangeCount] = take(5) as [number, number, number, number, number]
    const entries = take(MAX_LEGS, position.legs.length)
    const legValues = take(MAX_LEGS, position.legs.length)
    const breakEvens = take(MAX_EDGES, breakEvenCount)
    const from = take(MAX_EDGES, rangeCount)
    const to = take(MAX_EDGES, rangeCount)
    const [profit, delta, gamma, vega, theta, rho] = take(6) as [number, number, number, number, number, number]
    return {
      cost,
      maxProfit,
      minProfit,
      breakEvens,
      profitRanges: from.map((start, i) => ({ from: start, to: to[i]! })),
      entries,
      legValues,
      profit,
      greeks: { delta, gamma, vega, theta, rho },
    }
  }

  /** Profit at each share price, one row per time. */
  positionGrid(position: EnginePosition, times: number[], spots: number[], volShift: number): number[][] {
    const cells = this.run(
      'position_grid',
      [...packPosition(position), volShift, times.length, ...times, ...spots],
      times.length * spots.length,
    )
    return times.map((_, row) => cells.slice(row * spots.length, (row + 1) * spots.length))
  }

  hedgePath(hedge: EngineHedge, path: number): HedgePath {
    const output = this.run('hedge_path', packHedge(hedge, path), 4 + ROW * (hedge.steps + 1))
    const [trades, realised, tradedPrice, fairPrice] = output as [number, number, number, number]
    const column = (offset: number) => Array.from({ length: hedge.steps + 1 }, (_, i) => output[4 + i * ROW + offset]!)
    return {
      trades,
      realised,
      tradedPrice,
      fairPrice,
      spots: column(0),
      shares: column(1),
      profits: column(2),
      jumps: column(3),
      parts: unpackParts(output.slice(-PART_COUNT)),
    }
  }

  /** The first `count` paths, each thinned to at most 120 points. */
  hedgeCrowd(hedge: EngineHedge, count: number): CrowdPath[] {
    const points = Math.min(120, hedge.steps)
    const steps = Array.from({ length: points + 1 }, (_, i) => Math.round((i * hedge.steps) / points))
    const at = steps.map((step) => step / hedge.steps)
    return Array.from({ length: count }, (_, path) => {
      const { spots, profits } = this.hedgePath(hedge, path)
      return { at, spots: steps.map((step) => spots[step]!), profits: steps.map((step) => profits[step]!) }
    })
  }

  /** Paths are numbered, so any one of them can be replayed with `hedgePath`. */
  hedgeBatch(hedge: EngineHedge, first: number, count: number): HedgeBatch {
    const output = this.run('hedge_batch', packHedge(hedge, first), PART_COUNT + 2 * count)
    return {
      sums: unpackParts(output.slice(0, PART_COUNT)),
      profits: output.slice(PART_COUNT, PART_COUNT + count),
      jumps: output.slice(PART_COUNT + count),
    }
  }

  /** All four methods after each number of paths. */
  monteCarlo(contract: Contract, seed: number, paths: number[]): Record<Method, Estimate>[] {
    const output = this.run('monte_carlo', [...pack(contract), seed, ...paths], paths.length * 8)
    return paths.map((_, row) => {
      const at = (i: number): Estimate => ({ price: output[row * 8 + i]!, standardError: output[row * 8 + i + 1]! })
      return { plain: at(0), antithetic: at(2), control: at(4), both: at(6) }
    })
  }

  chain(market: EngineMarket, quotes: EngineQuote[]): QuoteCheck[] {
    const rows = quotes.flatMap((q) => [q.kind === 'call' ? 0 : 1, q.strike, q.time, q.bid, q.ask])
    const output = this.run('check_chain', [market.spot, market.rate, market.dividend, ...rows], quotes.length * 11)
    const orNull = (value: number) => (Number.isNaN(value) ? null : value)
    return quotes.map((_, i) => {
      const row = output.slice(i * 11, (i + 1) * 11) as [
        number, number, number, number, number, number, number, number, number, number, number,
      ]
      const [bidVol, midVol, askVol, flags, order, spread, low, high, parity, forward, quotedForward] = row
      return {
        bidVol: orNull(bidVol),
        midVol: orNull(midVol),
        askVol: orNull(askVol),
        flags,
        orderWith: orNull(order),
        spreadWith: orNull(spread),
        butterflyWith: Number.isNaN(low) ? null : [low, high],
        parityWith: orNull(parity),
        forward,
        quotedForward: orNull(quotedForward),
      }
    })
  }
}
