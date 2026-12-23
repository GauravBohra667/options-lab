import { EngineError, type RequestName, type Requests, type ResponseMessage } from './protocol'

interface Waiting {
  resolve(value: unknown): void
  reject(error: Error): void
}

let worker: Worker | null = null
let nextId = 1
const waiting = new Map<number, Waiting>()

function start() {
  const created = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'pricing-engine' })
  created.onmessage = ({ data }: MessageEvent<ResponseMessage>) => {
    const request = waiting.get(data.id)
    if (!request) return
    waiting.delete(data.id)
    if (data.ok) request.resolve(data.result)
    else request.reject(new EngineError(data.code, data.message))
  }
  created.onerror = () => {
    // The worker itself failed. Fail everything waiting, and start afresh next time.
    created.terminate()
    worker = null
    for (const { reject } of waiting.values()) reject(new EngineError(null, 'The pricing engine stopped unexpectedly.'))
    waiting.clear()
  }
  return created
}

export function request<N extends RequestName>(name: N, params: Requests[N]['params']): Promise<Requests[N]['result']> {
  worker ??= start()
  const id = nextId++
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (value: unknown) => void, reject })
    worker!.postMessage({ id, name, params })
  })
}
