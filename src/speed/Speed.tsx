import { useEffect, useState } from 'react'
import { EngineProblem } from '../components/EngineProblem'
import { request } from '../engine/client'
import { EngineError } from '../engine/protocol'
import { compare, type Round } from './measure'
import { type Language, type Task, TASKS } from './tasks'

/** Long enough that a browser's coarse clock hardly matters. */
const SAMPLE_MS = 20
const ROUNDS = 15

const ABOUT: Record<Task, { name: string; note: string }> = {
  formula: { name: 'Price 1,000 options', note: 'Black-Scholes-Merton, a formula' },
  tree: { name: 'Price one American option', note: 'a binomial tree with 1,000 steps' },
  hedge: { name: 'Simulate 250 hedged paths', note: '45 days each, checked four times a day' },
}
const NAMES: Record<Language, string> = { rust: 'Rust', typescript: 'TypeScript' }

const time = (task: Task, language: Language, runs: number) => request('speed', { task, language, runs })

/** How many runs fill a sample. Finding out also warms up both compilers. */
async function fill(task: Task, language: Language): Promise<number> {
  let runs = 1
  while ((await time(task, language, runs)) < SAMPLE_MS && runs < 100_000) runs *= 2
  return runs
}

async function measure(task: Task, stopped: () => boolean): Promise<Round[]> {
  const runs = { rust: await fill(task, 'rust'), typescript: await fill(task, 'typescript') }
  const rounds: Round[] = []
  while (rounds.length < ROUNDS && !stopped()) {
    const round: Round = { rust: 0, typescript: 0 }
    // Taking turns at going first, so neither always gets the better moment.
    const order: Language[] = rounds.length % 2 ? ['typescript', 'rust'] : ['rust', 'typescript']
    for (const language of order) round[language] = (await time(task, language, runs[language])) / runs[language]
    rounds.push(round)
  }
  return rounds
}

type Results = Partial<Record<Task, Round[]>>

export function Speed() {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ results: Results; error: EngineError | null; done: boolean }>({
    results: {},
    error: null,
    done: false,
  })

  useEffect(() => {
    let stopped = false
    async function run() {
      const results: Results = {}
      for (const task of TASKS) {
        results[task] = await measure(task, () => stopped)
        if (stopped) return
        setState({ results: { ...results }, error: null, done: Object.keys(results).length === TASKS.length })
      }
    }
    run().catch((error: unknown) => {
      if (stopped) return
      setState({ results: {}, error: error instanceof EngineError ? error : new EngineError(null, String(error)), done: true })
    })
    return () => {
      stopped = true
    }
  }, [attempt])

  const { results, error, done } = state
  const running = TASKS.find((task) => !results[task])

  return (
    <div className="page">
      <section className="panel" aria-labelledby="speed-title">
        <div className="title-row">
          <h2 id="speed-title">Time for one run, shorter is better</h2>
          <button
            type="button"
            className="quiet-button small"
            disabled={!done}
            onClick={() => {
              setState({ results: {}, error: null, done: false })
              setAttempt((old) => old + 1)
            }}
          >
            Measure again
          </button>
        </div>
        {error && <EngineProblem message={error.message} fatal={error.code === null} />}
        {!error && (
          <p className="hint" role="status">
            {done ? 'Measured on this device just now.' : `Measuring ${TASKS.indexOf(running ?? 'formula') + 1} of ${TASKS.length}. This takes a few seconds.`}
          </p>
        )}
        {!error && TASKS.map((task) => <Race key={task} task={task} rounds={results[task] ?? null} />)}
      </section>

      <details className="panel maths">
        <summary>
          <h2>How it is measured</h2>
        </summary>
        <ul>
          <li>
            Both versions follow the same steps and return the same answers. Automatic tests compare them to at least
            seven decimal places.
          </li>
          <li>
            Each task first runs over and over, so the browser has finished optimising both. Then come {ROUNDS} rounds in
            which the two take turns, each for about {SAMPLE_MS} milliseconds. The figures are the medians.
          </li>
          <li>
            The time for Rust includes passing numbers in and out of WebAssembly, because the app has to pay that too.
          </li>
          <li>
            A winner is named only if it is at least 5% faster and wins at least four rounds in five.
          </li>
          <li>
            The first and last tasks lean on functions such as exp and log. TypeScript uses the browser’s own. Rust
            brings its own copies, so that it gives the same answer everywhere.
          </li>
          <li>
            These are three tasks on one device. Another browser, a phone or a low battery can change the result, and
            another programmer might write a faster version of either.
          </li>
        </ul>
        <p>
          The TypeScript version is only used on this page. Every other screen uses Rust.
        </p>
      </details>
    </div>
  )
}

function Race({ task, rounds }: { task: Task; rounds: Round[] | null }) {
  const { name, note } = ABOUT[task]
  const result = rounds && compare(rounds)
  const slowest = result ? Math.max(result.rust, result.typescript) : 1
  return (
    <div className="race" data-testid={`race-${task}`}>
      <h3>
        {name} <span className="note">{note}</span>
      </h3>
      <dl>
        {(['rust', 'typescript'] as const).map((language) => (
          <div key={language}>
            <dt>{NAMES[language]}</dt>
            <dd>
              <span className="race-track" aria-hidden="true">
                {result && <span className={`race-${language}`} style={{ width: `${(result[language] / slowest) * 100}%` }} />}
              </span>
              <b>{result ? duration(result[language]) : '…'}</b>
              <span className="note">{rounds && spread(rounds.map((round) => round[language]))}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p data-testid="verdict">
        {!result
          ? 'Waiting for its turn.'
          : result.faster
            ? `${NAMES[result.faster]} was ${result.times.toFixed(1)} times as fast.`
            : 'Too close to call.'}
      </p>
    </div>
  )
}

function duration(ms: number): string {
  return ms < 1 ? `${(ms * 1000).toFixed(0)} µs` : `${ms.toFixed(ms < 10 ? 2 : 1)} ms`
}

function spread(values: number[]): string {
  return `from ${duration(Math.min(...values))} to ${duration(Math.max(...values))}`
}
