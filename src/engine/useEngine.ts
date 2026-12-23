import { useEffect, useRef, useState } from 'react'
import { request } from './client'
import { EngineError, type RequestName, type Requests } from './protocol'

export interface EngineState<P, T> {
  /** The inputs that produced `result`, which can lag behind the newest ones. */
  params: P | null
  /** The latest good result. Kept while newer inputs are being worked out. */
  result: T | null
  error: EngineError | null
}

/**
 * Asks the engine again whenever `params` changes. While one answer is on its
 * way only the newest request waits behind it, so dragging a slider never
 * builds up a queue. `null` params pause it.
 */
export function useEngine<N extends RequestName>(name: N, params: Requests[N]['params'] | null) {
  type Params = Requests[N]['params']
  type Result = Requests[N]['result']
  const [state, setState] = useState<EngineState<Params, Result>>({ params: null, result: null, error: null })
  const latest = useRef<Params | null>(null)
  const busy = useRef(false)
  const alive = useRef(true)
  const key = JSON.stringify(params)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    latest.current = JSON.parse(key) as Params | null
    async function drain() {
      if (busy.current) return
      busy.current = true
      while (latest.current !== null && alive.current) {
        const current = latest.current
        latest.current = null
        try {
          const result = await request(name, current)
          if (alive.current) setState({ params: current, result, error: null })
        } catch (error) {
          const wrapped = error instanceof EngineError ? error : new EngineError(null, String(error))
          if (alive.current) setState({ params: null, result: null, error: wrapped })
        }
      }
      busy.current = false
    }
    void drain()
  }, [name, key])

  return state
}
