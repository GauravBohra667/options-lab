import type { Language } from './tasks'

/** Milliseconds for one run of the task, in each language, measured back to back. */
export type Round = Record<Language, number>

export interface Comparison {
  rust: number
  typescript: number
  /** Null when the measurements do not settle it. */
  faster: Language | null
  /** How many times faster. */
  times: number
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

/** Smaller gaps than this are not worth calling a win. */
const CLOSE = 1.05

/** Medians, so one slow moment on a busy computer does not decide it. */
export function compare(rounds: Round[]): Comparison {
  const rust = median(rounds.map((round) => round.rust))
  const typescript = median(rounds.map((round) => round.typescript))
  const leader: Language = rust <= typescript ? 'rust' : 'typescript'
  const times = Math.max(rust, typescript) / Math.min(rust, typescript)
  const won = rounds.filter((round) => (round.rust <= round.typescript ? 'rust' : 'typescript') === leader).length
  return { rust, typescript, times, faster: times >= CLOSE && won >= 0.8 * rounds.length ? leader : null }
}
