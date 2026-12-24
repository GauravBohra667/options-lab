import type { Engine } from '../engine/engine'
import type { Contract, EngineHedge } from '../engine/protocol'
import { american, hedgeProfits, prices } from './plain'

export const TASKS = ['formula', 'tree', 'hedge'] as const
export type Task = (typeof TASKS)[number]
export type Language = 'rust' | 'typescript'

const OPTION: Contract = { kind: 'put', spot: 100, strike: 100, time: 45 / 365, rate: 0.04, dividend: 0.01, vol: 0.2 }
const SPOTS = Array.from({ length: 1_000 }, (_, i) => 60 + i * 0.08)
const TREE_STEPS = 1_000
/** The opening trade of the hedging simulator, one batch of it. */
const HEDGE: EngineHedge = {
  option: { ...OPTION, kind: 'call' },
  quantity: 100,
  realised: 0.32,
  jumps: { rate: 0, mean: 0, spread: 0 },
  drift: 0.04,
  steps: 180,
  hedgeEvery: 4,
  cost: 0.0005,
  seed: 2026,
}
const PATHS = 250

/** One run of a task. Both languages return the same answers, which tests check. */
export function runTask(engine: Engine, task: Task, language: Language): number[] {
  const rust = language === 'rust'
  switch (task) {
    case 'formula':
      return rust ? engine.curve(OPTION, SPOTS, 0) : prices(OPTION, SPOTS)
    case 'tree':
      return [rust ? engine.american(OPTION, TREE_STEPS).price : american(OPTION, TREE_STEPS)]
    case 'hedge':
      return rust ? engine.hedgeBatch(HEDGE, 0, PATHS).profits : hedgeProfits(HEDGE, 0, PATHS)
  }
}

/** Milliseconds for so many runs in a row. */
export function timeTask(engine: Engine, task: Task, language: Language, runs: number): number {
  const start = performance.now()
  for (let i = 0; i < runs; i++) runTask(engine, task, language)
  return performance.now() - start
}
