import { useEffect, useState } from 'react'
import { request } from '../engine/client'
import { EngineError, type EngineHedge, type ProfitParts } from '../engine/protocol'

const CHUNK = 250
/** Too few paths make a jumpy picture, so wait for this many. */
const FIRST_LOOK = 1_000

export interface Simulation {
  /** The inputs these results belong to. */
  hedge: EngineHedge
  profits: number[]
  /** How many times each path jumped. */
  jumps: number[]
  /** Average of each part. */
  parts: ProfitParts
}

/**
 * Runs many paths in small pieces, so results appear as they arrive and the
 * engine stays free to answer a moving slider in between.
 */
export function useSimulation(hedge: EngineHedge, total: number) {
  const [state, setState] = useState<{ simulation: Simulation | null; error: EngineError | null }>({
    simulation: null,
    error: null,
  })
  const key = JSON.stringify(hedge)

  useEffect(() => {
    let cancelled = false
    const current = JSON.parse(key) as EngineHedge
    async function run() {
      const profits: number[] = []
      const jumps: number[] = []
      const sums: Partial<ProfitParts> = {}
      while (profits.length < total) {
        const count = Math.min(CHUNK, total - profits.length)
        const batch = await request('hedgeBatch', { hedge: current, first: profits.length, count })
        if (cancelled) return
        profits.push(...batch.profits)
        jumps.push(...batch.jumps)
        for (const [name, sum] of Object.entries(batch.sums) as [keyof ProfitParts, number][]) {
          sums[name] = (sums[name] ?? 0) + sum
        }
        if (profits.length % FIRST_LOOK === 0 || profits.length === total) {
          const parts = Object.fromEntries(
            Object.entries(sums).map(([name, sum]) => [name, sum / profits.length]),
          ) as unknown as ProfitParts
          setState({ simulation: { hedge: current, profits: [...profits], jumps: [...jumps], parts }, error: null })
        }
      }
    }
    run().catch((error: unknown) => {
      if (cancelled) return
      setState({ simulation: null, error: error instanceof EngineError ? error : new EngineError(null, String(error)) })
    })
    return () => {
      cancelled = true
    }
  }, [key, total])

  return state
}
