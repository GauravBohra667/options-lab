import { useMemo, useState } from 'react'
import { Segmented } from '../components/Segmented'
import { Term } from '../components/Term'
import { type Contract, type Estimate, type Method, METHODS } from '../engine/protocol'
import { useEngine } from '../engine/useEngine'
import { money, number } from '../lib/format'
import type { TermKey } from '../lib/glossary'
import { ConvergenceChart } from './ConvergenceChart'

const SIZES = [1_000, 10_000, 100_000, 1_000_000]
const FIRST = 100
const POINTS = 60

const NAMES: Record<Method, { name: string; short: string; term?: TermKey }> = {
  plain: { name: 'Plain', short: 'Plain', term: 'plainMethod' },
  antithetic: { name: 'Antithetic pairs', short: 'Antithetic', term: 'antithetic' },
  control: { name: 'Control variate', short: 'Control', term: 'controlPaths' },
  both: { name: 'Both together', short: 'Both' },
}

/** Path counts to report at: evenly spaced on a log scale, and even numbers. */
export function checkpoints(total: number): number[] {
  const counts = Array.from({ length: POINTS }, (_, i) => FIRST * (total / FIRST) ** (i / (POINTS - 1)))
  return [...new Set(counts.map((n) => 2 * Math.round(n / 2)))]
}

export function MonteCarloCard({ contract, american }: { contract: Contract; american: boolean }) {
  const [size, setSize] = useState(100_000)
  const [seed, setSeed] = useState(1)
  const [method, setMethod] = useState<Method>('both')
  const paths = useMemo(() => checkpoints(size), [size])
  const { params, result } = useEngine('monteCarlo', { contract, seed, paths })
  if (!result || !params) return null

  const last = result.steps[result.steps.length - 1]!
  const total = params.paths[params.paths.length - 1]!
  const chosen = last[method]
  const certain = last.plain.standardError < 1e-12

  return (
    <section className="panel" aria-labelledby="monte-title">
      <div className="title-row">
        <h2 id="monte-title">
          The same price by <Term name="monteCarlo">Monte Carlo</Term>
        </h2>
        <button type="button" className="quiet-button small" onClick={() => setSeed((old) => old + 1)}>
          New random numbers
        </button>
      </div>
      {american && <p className="hint">This simulates the European version. Early exercise needs a different method.</p>}
      <p className="simulated">
        <strong data-testid="simulated">{money(chosen.price)}</strong>
        <span className="hint">
          simulated, against {money(result.exact)} from the formula
        </span>
      </p>
      <p className="hint" data-testid="verdict">
        {certain ? (
          'Nothing is random here, so every path gives the same answer.'
        ) : (
          <Verdict {...chosen} exact={result.exact} />
        )}
      </p>
      <div className="field-head sizes">
        <span className="field-label">Paths</span>
        <select aria-label="Number of paths" value={size} onChange={(event) => setSize(Number(event.target.value))}>
          {SIZES.map((n) => (
            <option key={n} value={n}>
              {n.toLocaleString('en-US')}
            </option>
          ))}
        </select>
      </div>
      <Segmented<Method>
        legend="Method to show on the chart"
        name="method"
        value={method}
        onChange={setMethod}
        options={METHODS.map((value) => ({ value, label: NAMES[value].short }))}
      />
      <ConvergenceChart
        paths={params.paths}
        exact={result.exact}
        plain={result.steps.map((step) => step.plain)}
        chosen={method === 'plain' ? null : { name: NAMES[method].name, steps: result.steps.map((step) => step[method]) }}
      />
      <table className="methods">
        <caption className="visually-hidden">Every method after {total.toLocaleString('en-US')} paths</caption>
        <thead>
          <tr>
            <th scope="col">Method</th>
            <th scope="col">Price</th>
            <th scope="col">
              <Term name="standardError">Standard error</Term>
            </th>
            <th scope="col">
              <Term name="worthPaths">As good as</Term>
            </th>
          </tr>
        </thead>
        <tbody>
          {METHODS.map((name) => (
            <tr key={name}>
              <th scope="row"><MethodName {...NAMES[name]} /></th>
              <td>{money(last[name].price)}</td>
              <td>${number(last[name].standardError, 4)}</td>
              <td>{certain ? '–' : `${worth(last.plain, last[name], total)} paths`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">
        Each method uses {total.toLocaleString('en-US')} payoffs, so the comparison is fair. The formula is quicker and
        exact here. Simulation earns its keep on options that have no formula.
      </p>
    </section>
  )
}

function MethodName({ name, term }: { name: string; term?: TermKey }) {
  return term ? <Term name={term}>{name}</Term> : name
}

function Verdict({ price, standardError, exact }: Estimate & { exact: number }) {
  const reach = 1.96 * standardError
  return (
    <>
      The <Term name="range95">95% range</Term> is {money(price - reach)} to {money(price + reach)}.{' '}
      {Math.abs(price - exact) <= reach
        ? 'The exact price is inside it.'
        : 'The exact price is just outside, which should happen about 1 time in 20.'}
    </>
  )
}

/** Plain paths needed for the same precision, to two significant figures. */
function worth(plain: Estimate, method: Estimate, total: number): string {
  const equal = total * (plain.standardError / method.standardError) ** 2
  if (!Number.isFinite(equal)) return 'countless'
  return Number(equal.toPrecision(2)).toLocaleString('en-US', { notation: equal >= 1e6 ? 'compact' : 'standard' })
}
