/** Summaries of many simulated profits. */

export interface Stats {
  mean: number
  /** How far luck could easily have moved the mean. */
  standardError: number
  deviation: number
  /** Share of paths that made money, 0 to 1. */
  winners: number
  /** One path in 20 did worse than this. */
  fifthPercentile: number
  /** Path numbers. */
  best: number
  worst: number
  /** The path whose profit is in the middle. */
  typical: number
}

export function summarise(profits: number[]): Stats {
  const count = profits.length
  const mean = profits.reduce((sum, p) => sum + p, 0) / count
  const squares = profits.reduce((sum, p) => sum + (p - mean) ** 2, 0)
  const deviation = Math.sqrt(squares / Math.max(1, count - 1))
  const order = profits.map((_, i) => i).sort((a, b) => profits[a]! - profits[b]!)
  return {
    mean,
    standardError: deviation / Math.sqrt(count),
    deviation,
    winners: profits.filter((p) => p > 0).length / count,
    fifthPercentile: profits[order[Math.floor(count * 0.05)]!]!,
    best: order[count - 1]!,
    worst: order[0]!,
    typical: order[Math.floor(count / 2)]!,
  }
}

export interface Bar {
  from: number
  to: number
  count: number
}

/**
 * Equal bars with an edge exactly at zero, so no bar mixes profit and loss.
 * The few most extreme results go in the end bars, or they would squash the rest.
 */
export function histogram(profits: number[], target: number): Bar[] {
  const sorted = [...profits].sort((a, b) => a - b)
  const low = sorted[Math.floor(sorted.length * 0.003)]!
  const high = sorted[Math.ceil(sorted.length * 0.997) - 1]!
  // Identical results still need a bar to stand in.
  const rough = Math.max((high - low) / target, Math.abs(high) / 100, 0.01)
  const power = 10 ** Math.floor(Math.log10(rough))
  const width = [1, 2, 2.5, 5, 10].map((m) => m * power).find((w) => w >= rough * 0.999)!
  let first = Math.floor(low / width)
  let last = Math.max(first, Math.ceil(high / width) - 1)
  // A rare loss must not be folded into a profit bar, or the other way round.
  if (first === 0 && sorted[0]! < 0) first = -1
  if (last === -1 && sorted[sorted.length - 1]! >= 0) last = 0
  const bars = Array.from({ length: last - first + 1 }, (_, i) => ({
    from: (first + i) * width,
    to: (first + i + 1) * width,
    count: 0,
  }))
  for (const profit of profits) {
    const index = Math.min(last, Math.max(first, Math.floor(profit / width))) - first
    bars[index]!.count++
  }
  return bars
}
