import { Engine } from './engine'
import wasmUrl from './engine.wasm?url'
import { EngineError, type RequestMessage, type Requests, type ResponseMessage } from './protocol'

async function load() {
  const response = await fetch(wasmUrl)
  if (!response.ok) throw new Error(`The pricing engine could not be downloaded (${response.status}).`)
  // Compiling from bytes works whatever content type the host sends.
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), {})
  return new Engine(instance)
}

const ready = load()
// Each request reports the failure itself; this stops a duplicate console error.
ready.catch(() => {})

function quote(engine: Engine, params: Requests['quote']['params']): Requests['quote']['result'] {
  const { contract, american, steps, spots, curveSteps } = params
  return {
    european: engine.european(contract),
    american: american ? engine.american(contract, steps) : null,
    curve: engine.curve(contract, spots, american ? curveSteps : 0),
  }
}

self.onmessage = async ({ data }: MessageEvent<RequestMessage>) => {
  let response: ResponseMessage
  try {
    const engine = await ready
    const result =
      data.name === 'quote'
        ? quote(engine, data.params)
        : engine.impliedVol(data.params.contract, data.params.marketPrice)
    response = { id: data.id, ok: true, result }
  } catch (error) {
    response = {
      id: data.id,
      ok: false,
      code: error instanceof EngineError ? error.code : null,
      message: error instanceof Error ? error.message : String(error),
    }
  }
  self.postMessage(response)
}
