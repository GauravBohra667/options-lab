import { useEffect, useMemo, useRef, useState } from 'react'
import { Amount } from '../components/Amount'
import { EngineProblem } from '../components/EngineProblem'
import { NumberField } from '../components/NumberField'
import { Segmented } from '../components/Segmented'
import { Term } from '../components/Term'
import { useIsAbove } from '../components/useIsAbove'
import { useEngine } from '../engine/useEngine'
import { money, portion, signedMoney } from '../lib/format'
import { SaveImage } from '../summary/SaveImage'
import { hedgeCard } from '../summary/cards'
import { Breakdown } from './Breakdown'
import { Distribution } from './Distribution'
import { explain } from './explain'
import { EXAMPLE, FREQUENCIES, type Frequency, type Inputs, LIMITS, matchStory, OPENING_PATH, parseInputs, PATHS, STORIES, toEngine } from './hedge'
import { HedgeMaths } from './HedgeMaths'
import { PathPlayer } from './PathPlayer'
import { JumpSplit } from './JumpSplit'
import { type Stats, summarise } from './stats'
import { useSimulation } from './useSimulation'

const STORAGE_KEY = 'options-lab:hedge'
/** Other paths drawn behind the one being watched. */
const CROWD = 60

function restore(): Inputs {
  try {
    return parseInputs(sessionStorage.getItem(STORAGE_KEY)) ?? EXAMPLE
  } catch {
    return EXAMPLE
  }
}

export function Simulator() {
  const [inputs, setInputs] = useState(restore)
  const [pathNumber, setPathNumber] = useState(OPENING_PATH)
  // Counts deliberate choices, which replay the animation. Sliders do not.
  const [plays, setPlays] = useState(0)
  const set = <K extends keyof Inputs>(key: K) => (value: Inputs[K]) => setInputs((old) => ({ ...old, [key]: value }))

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(inputs))
    } catch {
      // Private browsing can forbid storage. Nothing else depends on it.
    }
  }, [inputs])

  const hedge = useMemo(() => toEngine(inputs), [inputs])
  const { params: shown, result: view, error } = useEngine('hedgePath', { hedge, path: pathNumber, crowd: CROWD })
  const path = view?.path ?? null
  const { simulation, error: simulationError } = useSimulation(hedge, PATHS)
  const stats = useMemo(() => (simulation ? summarise(simulation.profits) : null), [simulation])

  const story = matchStory(inputs)
  const headline = useRef<HTMLElement>(null)
  const headlineHidden = useIsAbove(headline)
  const problem = error ?? simulationError

  function watch(next: number) {
    setPathNumber(next)
    setPlays((old) => old + 1)
  }

  // The inputs behind the path on screen, so words and numbers always match.
  const settled = shown !== null && JSON.stringify(shown.hedge) === JSON.stringify(hedge)
  const pathInputs = useLast(settled ? inputs : null)
  // An image must not mix the path of one setup with the averages of another.
  const complete = settled && simulation?.profits.length === PATHS && JSON.stringify(simulation.hedge) === JSON.stringify(hedge)
  const profit = path ? path.profits[path.profits.length - 1]! : 0
  const why = path && pathInputs ? explain(pathInputs, { ...path, profit, jumps: path.jumps[path.jumps.length - 1]! }) : null

  return (
    <>
      <section className="panel presets" aria-labelledby="stories-title">
        <h2 id="stories-title" className="visually-hidden">
          Choose a story
        </h2>
        <div className="chips">
          {STORIES.map((item) => (
            <button
              key={item.name}
              type="button"
              aria-pressed={story === item}
              onClick={() => {
                setInputs((old) => ({ ...old, ...item.setup }))
                setPlays((old) => old + 1)
              }}
            >
              {item.name}
            </button>
          ))}
        </div>
        <p className="hint">{story?.idea ?? 'Your own setup. Choose a story above to start again.'}</p>
      </section>

      <div className="workbench">
        <section className="panel controls" aria-labelledby="controls-title">
          <h2 id="controls-title">Your trade</h2>
          <Segmented
            legend="Buy or sell the option"
            name="side"
            value={inputs.side}
            onChange={set('side')}
            options={[
              { value: 'buy', label: 'Buy' },
              { value: 'sell', label: 'Sell' },
            ]}
          />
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
          <NumberField
            label="Implied volatility"
            term="tradedVol"
            suffix="%"
            value={inputs.implied}
            {...LIMITS.implied}
            slider={{ min: 5, max: 80, step: 1 }}
            onChange={set('implied')}
          />
          <NumberField
            label="Realised volatility"
            term="realised"
            suffix="%"
            value={inputs.realised}
            {...LIMITS.realised}
            slider={{ min: 5, max: 80, step: 1 }}
            onChange={set('realised')}
          />
          <NumberField
            label="Jumps a year"
            term="jumps"
            value={inputs.jumpRate}
            {...LIMITS.jumpRate}
            slider={{ min: 0, max: 12, step: 1 }}
            onChange={set('jumpRate')}
          />
          {inputs.jumpRate > 0 && (
            <div className="pair">
              <NumberField stacked label="Average jump" term="jumpSize" suffix="%" value={inputs.jumpSize} {...LIMITS.jumpSize} onChange={set('jumpSize')} />
              <NumberField stacked label="Jump variation" term="jumpSpread" suffix="%" value={inputs.jumpSpread} {...LIMITS.jumpSpread} onChange={set('jumpSpread')} />
            </div>
          )}
          <div className="field-head">
            <span className="field-label">
              <Term name="hedgeEvery">Hedge</Term>
            </span>
            <select aria-label="How often to hedge" value={inputs.frequency} onChange={(event) => set('frequency')(event.target.value as Frequency)}>
              {Object.entries(FREQUENCIES).map(([key, { label }]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <NumberField
            label="Trading cost"
            term="tradingCost"
            suffix="%"
            value={inputs.cost}
            {...LIMITS.cost}
            slider={{ min: 0, max: 0.5, step: 0.01 }}
            onChange={set('cost')}
          />
          <details className="more">
            <summary>Option and market</summary>
            <div className="pair">
              <NumberField stacked label="Share price at start" term="spot" prefix="$" value={inputs.spot} {...LIMITS.spot} onChange={set('spot')} />
              <NumberField stacked label="Strike price" term="strike" prefix="$" value={inputs.strike} {...LIMITS.strike} onChange={set('strike')} />
              <NumberField stacked whole label="Days to expiry" term="expiry" value={inputs.days} {...LIMITS.days} onChange={set('days')} />
              <NumberField stacked whole label="Shares covered" term="covered" value={inputs.covered} {...LIMITS.covered} onChange={set('covered')} />
              <NumberField stacked label="Yearly return" term="drift" suffix="%" value={inputs.drift} {...LIMITS.drift} onChange={set('drift')} />
              <NumberField stacked label="Interest rate" term="rate" suffix="%" value={inputs.rate} {...LIMITS.rate} onChange={set('rate')} />
              <NumberField stacked label="Dividend yield" term="dividend" suffix="%" value={inputs.dividend} {...LIMITS.dividend} onChange={set('dividend')} />
            </div>
          </details>
          <button type="button" className="quiet-button" onClick={() => setInputs(EXAMPLE)}>
            Reset to the example
          </button>
        </section>

        <div className="results">
          <section ref={headline} className="panel headline" aria-labelledby="path-title">
            <div className="title-row">
              <h2 id="path-title">
                One possible future <span className="count">path {(pathNumber + 1).toLocaleString('en-US')} of {PATHS.toLocaleString('en-US')}</span>
              </h2>
              <button type="button" className="quiet-button small" onClick={() => watch((pathNumber + 1) % PATHS)}>
                Another path
              </button>
            </div>
            {problem && <EngineProblem message={problem.message} fatal={problem.code === null} />}
            {!problem && !path && <p className="waiting">Working…</p>}
            {!problem && view && path && shown && pathInputs && (
              <PathPlayer path={path} crowd={view.crowd} strike={shown.hedge.option.strike} frequency={pathInputs.frequency} playKey={String(plays)} />
            )}
          </section>

          {!problem && path && why && pathInputs && (
            <section className="panel" aria-labelledby="why-title">
              <h2 id="why-title">Why this path ended at {signedMoney(profit)}</h2>
              <p className="why" data-testid="why">
                {why.headline}
              </p>
              <ul className="reasons">
                {why.details.map((detail) => (
                  <li key={detail}>{keepSigns(detail)}</li>
                ))}
              </ul>
              <Breakdown
                path={path.parts}
                average={simulation?.parts ?? null}
                averageOf={simulation?.profits.length ?? PATHS}
                hasDividend={pathInputs.dividend !== 0}
                hasJumps={pathInputs.jumpRate > 0}
              />
            </section>
          )}

          {!problem && path && pathInputs && simulation && stats && (
            <section className="panel" aria-labelledby="many-title">
              <div className="title-row">
                <h2 id="many-title">The same trade, {simulation.profits.length.toLocaleString('en-US')} times</h2>
                <SaveImage name="options-lab-hedging.png" card={complete ? () => hedgeCard({ inputs: pathInputs, path, pathNumber: shown!.path, crowd: view!.crowd, stats, count: simulation.profits.length }) : null} />
              </div>
              <Results stats={stats} />
              <Distribution profits={simulation.profits} mean={stats.mean} current={profit} />
              {simulation.hedge.jumps.rate > 0 && <JumpSplit profits={simulation.profits} jumps={simulation.jumps} />}
              <div className="watch">
                <span>Watch the</span>
                {(['best', 'typical', 'worst'] as const).map((name) => (
                  <button
                    key={name}
                    type="button"
                    className="quiet-button small"
                    onClick={() => {
                      watch(stats[name])
                      headline.current?.scrollIntoView({ block: 'start' })
                    }}
                  >
                    {name} path
                  </button>
                ))}
              </div>
              <p className="hint">{edge(pathInputs, path.tradedPrice, path.fairPrice)}</p>
            </section>
          )}
          {!problem && path && pathInputs && <HedgeMaths inputs={pathInputs} path={path} />}
        </div>

        {/* Phones only: keeps the average in view while using the controls. */}
        {headlineHidden && stats && !problem && (
          <div className="price-bar" aria-hidden="true">
            <span>Average result</span>
            <strong>{signedMoney(stats.mean)}</strong>
          </div>
        )}
      </div>
    </>
  )
}

/** Stops a line from breaking between a minus sign and its number. */
const keepSigns = (text: string) => text.replaceAll('\u2212$', '\u2212\u2060$')

/** The newest value that was not null. */
function useLast<T>(value: T | null): T | null {
  const [last, setLast] = useState(value)
  const key = JSON.stringify(value)
  if (value !== null && key !== JSON.stringify(last)) setLast(value)
  return value ?? last
}

function Results({ stats }: { stats: Stats }) {
  return (
    <dl className="stats">
      <div>
        <dt>
          <Term name="average">Average</Term>
        </dt>
        <dd data-testid="average">
          <Amount value={stats.mean} />
          <span className="unit">± {money(stats.standardError)}</span>
        </dd>
      </div>
      <div>
        <dt>Made money</dt>
        <dd data-testid="winners">{portion(stats.winners)}</dd>
      </div>
      <div>
        <dt>
          <Term name="spread">Usual spread</Term>
        </dt>
        <dd data-testid="spread">{money(stats.deviation)}</dd>
      </div>
      <div>
        <dt>
          <Term name="badCase">Bad case</Term>
        </dt>
        <dd>
          <Amount value={stats.fifthPercentile} />
        </dd>
      </div>
    </dl>
  )
}

function edge(inputs: Inputs, traded: number, fair: number): string {
  const gain = (fair - traded) * (inputs.side === 'buy' ? inputs.covered : -inputs.covered)
  const opening = `You ${inputs.side === 'buy' ? 'paid' : 'were paid'} ${money(traded)} a share. ${inputs.jumpRate > 0 ? 'With the share’s real volatility and its jumps,' : 'At the share’s real volatility'} the option was worth ${money(fair)}.`
  if (Math.abs(gain) < 0.005) return `${opening} So you had no edge, and the average result is roughly minus your trading costs.`
  return `${opening} That gave you ${gain > 0 ? 'an edge' : 'a disadvantage'} of ${money(Math.abs(gain))} before trading costs.`
}
