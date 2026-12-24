import { timeTask } from '../speed/tasks'
import { Engine } from './engine'
import wasmUrl from './engine.wasm?url'
import { EngineError, type RequestMessage, type Requests, type ResponseMessage } from './protocol'

async function load() {
  const response = await fetch(wasmUrl).catch(() => null)
  if (!response?.ok) {
    throw new Error('Part of the app could not be downloaded. Check your connection, then reload the page.')
  }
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

function position(engine: Engine, params: Requests['position']['params']): Requests['position']['result'] {
  const { scenario, spots, heatTimes, heatSpots } = params
  const [atExpiry] = engine.positionGrid(params.position, [0], spots, 0) as [number[]]
  const [inScenario] = engine.positionGrid(params.position, [scenario.time], spots, scenario.volShift) as [number[]]
  return {
    summary: engine.positionSummary(params.position, scenario),
    atExpiry,
    inScenario,
    heat: engine.positionGrid(params.position, heatTimes, heatSpots, scenario.volShift),
  }
}

function answer(engine: Engine, message: RequestMessage) {
  switch (message.name) {
    case 'quote':
      return quote(engine, message.params)
    case 'impliedVol':
      return engine.impliedVol(message.params.contract, message.params.marketPrice)
    case 'position':
      return position(engine, message.params)
    case 'monteCarlo': {
      const { contract, seed, paths } = message.params
      return { exact: engine.european(contract).price, steps: engine.monteCarlo(contract, seed, paths) }
    }
    case 'chain':
      return engine.chain(message.params.market, message.params.quotes)
    case 'hedgePath':
      return {
        path: engine.hedgePath(message.params.hedge, message.params.path),
        crowd: engine.hedgeCrowd(message.params.hedge, message.params.crowd),
      }
    case 'speed':
      return timeTask(engine, message.params.task, message.params.language, message.params.runs)
    case 'hedgeBatch':
      return engine.hedgeBatch(message.params.hedge, message.params.first, message.params.count)
  }
}

self.onmessage = async ({ data }: MessageEvent<RequestMessage>) => {
  let response: ResponseMessage
  try {
    response = { id: data.id, ok: true, result: answer(await ready, data) }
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
