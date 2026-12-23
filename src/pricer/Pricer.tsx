import { useEffect, useMemo, useRef, useState } from 'react'
import { LineChart } from '../components/LineChart'
import { NumberField } from '../components/NumberField'
import { Segmented } from '../components/Segmented'
import { Term } from '../components/Term'
import { useEngine } from '../engine/useEngine'
import { days, money, number } from '../lib/format'
import { type Inputs, toContract, toEverydayGreeks } from '../lib/units'
import { ImpliedVolCard } from './ImpliedVolCard'
import { Maths } from './Maths'

const EXAMPLE: Inputs = {
  kind: 'call',
  style: 'european',
  spot: 100,
  strike: 105,
  days: 90,
  vol: 25,
  rate: 4,
  dividend: 1,
}

const TREE_STEPS = 1000
const CURVE_STEPS = 200
const CURVE_POINTS = 101
const STORAGE_KEY = 'options-lab:pricer'

function restore(): Inputs {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<Inputs> | null
    const matches =
      saved && Object.entries(EXAMPLE).every(([key, value]) => typeof saved[key as keyof Inputs] === typeof value)
    return matches ? (saved as Inputs) : EXAMPLE
  } catch {
    return EXAMPLE
  }
}

export function Pricer() {
  const [inputs, setInputs] = useState(restore)
  const set = <K extends keyof Inputs>(key: K) => (value: Inputs[K]) => setInputs((old) => ({ ...old, [key]: value }))

  // Survives a reload, including the one that installs an update.
  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(inputs))
    } catch {
      // Private browsing can forbid storage. Nothing else depends on it.
    }
  }, [inputs])

  const isAmerican = inputs.style === 'american'
  const contract = useMemo(() => toContract(inputs), [inputs])
  const spots = useMemo(() => {
    // Wide enough to show the bend at the strike and where the price could go.
    const reach = Math.max(0.2, Math.min(0.8, 3 * contract.vol * Math.sqrt(contract.time)))
    const centre = [inputs.spot, inputs.strike]
    const low = Math.max(inputs.spot / 1000, Math.min(...centre) * (1 - reach))
    const high = Math.max(...centre) * (1 + reach)
    return Array.from({ length: CURVE_POINTS }, (_, i) => low + ((high - low) * i) / (CURVE_POINTS - 1))
  }, [contract.vol, contract.time, inputs.spot, inputs.strike])

  const { params: priced, result, error } = useEngine('quote', {
    contract,
    american: isAmerican,
    steps: TREE_STEPS,
    spots,
    curveSteps: CURVE_STEPS,
  })

  const headline = useRef<HTMLElement>(null)
  const headlineHidden = useIsAbove(headline)

  const isCall = inputs.kind === 'call'
  const value = result ? (result.american?.price ?? result.european.price) : null
  // Draw the chart from the inputs behind the result, so both lines always match.
  const shown = priced?.contract ?? contract
  const payoff = (priced?.spots ?? []).map((s) =>
    Math.max(0, shown.kind === 'call' ? s - shown.strike : shown.strike - s),
  )

  return (
    <div className="pricer">
      <section className="panel controls" aria-labelledby="controls-title">
        <h2 id="controls-title">Your option</h2>
        <Segmented
          legend="Call or put"
          name="kind"
          value={inputs.kind}
          onChange={set('kind')}
          options={[
            { value: 'call', label: 'Call' },
            { value: 'put', label: 'Put' },
          ]}
        />
        <p className="hint">
          {isCall ? (
            <>
              A <Term name="call">call</Term> is the right to buy. You want the share to rise.
            </>
          ) : (
            <>
              A <Term name="put">put</Term> is the right to sell. You want the share to fall.
            </>
          )}
        </p>
        <Segmented
          legend="European or American"
          name="style"
          value={inputs.style}
          onChange={set('style')}
          options={[
            { value: 'european', label: 'European' },
            { value: 'american', label: 'American' },
          ]}
        />
        <p className="hint">
          {isAmerican ? (
            <>
              <Term name="american">American</Term> options can be used any day until expiry.
            </>
          ) : (
            <>
              <Term name="european">European</Term> options can be used only at expiry.
            </>
          )}
        </p>
        <NumberField
          label="Share price"
          term="spot"
          prefix="$"
          value={inputs.spot}
          min={0.01}
          max={1_000_000}
          slider={{ min: 1, max: 250, step: 1 }}
          onChange={set('spot')}
        />
        <NumberField
          label="Strike price"
          term="strike"
          prefix="$"
          value={inputs.strike}
          min={0.01}
          max={1_000_000}
          slider={{ min: 1, max: 250, step: 1 }}
          onChange={set('strike')}
        />
        <NumberField
          label="Days to expiry"
          term="expiry"
          value={inputs.days}
          min={0}
          max={3650}
          slider={{ min: 0, max: 730, step: 1 }}
          onChange={set('days')}
        />
        <NumberField
          label="Volatility"
          term="volatility"
          suffix="%"
          value={inputs.vol}
          min={0}
          max={1000}
          slider={{ min: 0, max: 100, step: 1 }}
          onChange={set('vol')}
        />
        <NumberField
          label="Interest rate"
          term="rate"
          suffix="%"
          value={inputs.rate}
          min={-20}
          max={100}
          slider={{ min: 0, max: 15, step: 0.25 }}
          onChange={set('rate')}
        />
        <NumberField
          label="Dividend yield"
          term="dividend"
          suffix="%"
          value={inputs.dividend}
          min={0}
          max={100}
          slider={{ min: 0, max: 15, step: 0.25 }}
          onChange={set('dividend')}
        />
        <button type="button" className="quiet-button" onClick={() => setInputs(EXAMPLE)}>
          Reset to the example
        </button>
      </section>

      <div className="results">
        <section ref={headline} className="panel headline" aria-labelledby="value-title">
          <h2 id="value-title">
            <Term name="value">Fair value</Term> of this {inputs.style === 'american' ? 'American' : 'European'}{' '}
            {inputs.kind}
          </h2>
          {error ? (
            <EngineProblem message={error.message} fatal={error.code === null} />
          ) : (
            <>
              <p className="hero" data-testid="price">
                {value === null ? <span className="waiting">Working…</span> : money(value)}
              </p>
              {value !== null && <Summary inputs={inputs} value={value} />}
              {result?.american && (
                <dl className="premium" data-testid="premium">
                  <div>
                    <dt>Same option, European</dt>
                    <dd>{money(result.american.european)}</dd>
                  </div>
                  <div>
                    <dt>
                      <Term name="premium">Early exercise premium</Term>
                    </dt>
                    <dd>+{money(result.american.premium)}</dd>
                  </div>
                  <div>
                    <dt>American value</dt>
                    <dd>{money(result.american.price)}</dd>
                  </div>
                </dl>
              )}
              {result?.american && <EarlyExercise inputs={inputs} {...result.american} />}
            </>
          )}
        </section>

        {result && priced && !error && (
          <>
            <section className="panel" aria-labelledby="chart-title">
              <h2 id="chart-title">Value at different share prices</h2>
              <LineChart
                label="Option value and payoff by share price"
                xName="Share price"
                x={priced.spots}
                series={[
                  { name: 'Payoff at expiry', values: payoff, tone: 'quiet' },
                  { name: 'Value today', values: result.curve, tone: 'accent' },
                ]}
                markers={
                  shown.spot === shown.strike
                    ? [{ name: 'Price now and strike', x: shown.spot }]
                    : [
                        { name: 'Price now', x: shown.spot },
                        { name: 'Strike', x: shown.strike },
                      ]
                }
                formatX={money}
                formatY={money}
                start={shown.spot}
              />
            </section>

            <section className="panel" aria-labelledby="greeks-title">
              <h2 id="greeks-title">What moves the price: the Greeks</h2>
              {isAmerican && (
                <p className="hint">These are for the European version. American Greeks can differ, most of all when early exercise is likely.</p>
              )}
              <Greeks greeks={toEverydayGreeks(result.european)} />
            </section>
          </>
        )}

        <ImpliedVolCard inputs={inputs} modelPrice={result?.european.price ?? null} />
        {result && !error && (
          <Maths contract={shown} european={result.european} american={result.american} steps={TREE_STEPS} />
        )}
      </div>

      {/* Phones only: repeats the price once the headline has scrolled away. */}
      {headlineHidden && value !== null && !error && (
        <div className="price-bar" aria-hidden="true">
          <span>
            {inputs.style === 'american' ? 'American' : 'European'} {inputs.kind}
          </span>
          <strong>{money(value)}</strong>
        </div>
      )}
    </div>
  )
}

/** True once the element has scrolled off the top of the screen. */
function useIsAbove(target: React.RefObject<HTMLElement | null>) {
  const [above, setAbove] = useState(false)
  useEffect(() => {
    if (!target.current) return
    const observer = new IntersectionObserver(
      ([entry]) => entry && setAbove(!entry.isIntersecting && entry.boundingClientRect.bottom <= 0),
    )
    observer.observe(target.current)
    return () => observer.disconnect()
  }, [target])
  return above
}

function Summary({ inputs, value }: { inputs: Inputs; value: number }) {
  const isCall = inputs.kind === 'call'
  if (inputs.days === 0) {
    return (
      <p className="summary">
        This option expires now, so it is worth exactly its payoff
        {value === 0 ? ': nothing.' : '.'}
      </p>
    )
  }
  const breakeven = isCall ? inputs.strike + value : inputs.strike - value
  return (
    <p className="summary">
      Pay about {money(value)} per share for the right to {isCall ? 'buy' : 'sell'} at {money(inputs.strike)}{' '}
      {inputs.style === 'american' ? 'any time in the next' : 'in'} {days(inputs.days)}. Held to expiry, you{' '}
      <Term name="breakeven">break even</Term> if the share ends at {money(breakeven)}.
    </p>
  )
}

function EarlyExercise({ inputs, premium, exerciseNow }: { inputs: Inputs; premium: number; exerciseNow: boolean }) {
  let text: string
  if (inputs.days === 0) return null
  if (exerciseNow) {
    text = 'In this model it is best to use this option straight away. Waiting gains nothing.'
  } else if (premium < 0.00005) {
    text =
      inputs.kind === 'call'
        ? 'Using this call early is not worth it here, so the American version adds nothing. Dividends are what can change that.'
        : 'Using this put early is not worth it here, so the American version adds nothing. Interest is what can change that.'
  } else {
    text =
      inputs.kind === 'call'
        ? 'The premium exists because using the call early lets you collect dividends.'
        : 'The premium exists because using the put early gets you the strike price sooner, and that cash earns interest.'
  }
  return <p className="hint">{text}</p>
}

function Greeks({ greeks }: { greeks: ReturnType<typeof toEverydayGreeks> }) {
  const undefinedNote = 'Undefined exactly at the strike with no time or volatility left'
  const tiles = [
    { term: 'delta', name: 'Delta', value: greeks.delta, digits: 3, unit: '$ per $1 rise in the share' },
    { term: 'gamma', name: 'Gamma', value: greeks.gamma, digits: 4, unit: 'change in delta per $1 rise' },
    { term: 'vega', name: 'Vega', value: greeks.vega, digits: 3, unit: '$ per 1 point rise in volatility' },
    { term: 'theta', name: 'Theta', value: greeks.theta, digits: 3, unit: '$ per calendar day' },
    { term: 'rho', name: 'Rho', value: greeks.rho, digits: 3, unit: '$ per 1 point rise in interest rate' },
  ] as const
  return (
    <dl className="greeks">
      {tiles.map((tile) => (
        <div key={tile.name}>
          <dt>
            <Term name={tile.term}>{tile.name}</Term>
          </dt>
          <dd>
            <span className="greek-value" data-testid={tile.term}>
              {number(tile.value, tile.digits)}
            </span>
            <span className="unit">{Number.isNaN(tile.value) ? undefinedNote : tile.unit}</span>
          </dd>
        </div>
      ))}
    </dl>
  )
}

function EngineProblem({ message, fatal }: { message: string; fatal: boolean }) {
  return (
    <div className="engine-problem" role="alert">
      <p>{message}</p>
      {fatal && (
        <button type="button" className="quiet-button" onClick={() => location.reload()}>
          Reload the page
        </button>
      )}
    </div>
  )
}
