/**
 * Calls the compiled Rust engine. Inputs and outputs are blocks of numbers
 * whose layouts are documented beside each function in `engine/src/ffi.rs`.
 */
import { type American, type Contract, ERROR_MESSAGES, EngineError, type European, type ImpliedVol } from './protocol'

type Call = (input: number, output: number, count?: number) => number

interface Exports {
  memory: WebAssembly.Memory
  alloc_f64(length: number): number
  free_f64(pointer: number, length: number): void
  european: Call
  american: Call
  solve_vol: Call
  price_curve: Call
}

const pack = (c: Contract) => [c.kind === 'call' ? 0 : 1, c.spot, c.strike, c.time, c.rate, c.dividend, c.vol]

export class Engine {
  private readonly wasm: Exports

  constructor(instance: WebAssembly.Instance) {
    this.wasm = instance.exports as unknown as Exports
  }

  private run(name: 'european' | 'american' | 'solve_vol' | 'price_curve', input: number[], outputLength: number) {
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
}
