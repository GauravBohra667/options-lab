import { useEffect, useMemo, useState } from 'react'
import { Amount } from '../components/Amount'
import { EngineProblem } from '../components/EngineProblem'
import { GreekTiles } from '../components/GreekTiles'
import { LineChart } from '../components/LineChart'
import { NumberField } from '../components/NumberField'
import { Term } from '../components/Term'
import type { PositionSummary } from '../engine/protocol'
import { useEngine } from '../engine/useEngine'
import { days as inDays, money, shortMoney, signedMoney } from '../lib/format'
import { niceTicks } from '../lib/ticks'
import { DAYS_PER_YEAR, toEverydayGreeks } from '../lib/units'
import { SaveImage } from '../summary/SaveImage'
import { strategyCard } from '../summary/cards'
import { Heatmap } from './Heatmap'
import { LegEditor } from './LegEditor'
import { type Leg, LIMITS, MAX_LEGS, type Position, toEngine } from './position'
import { buildLegs, EXAMPLE, matchPreset, type Preset, PRESETS, strikeStep } from './presets'
import { ShareButton } from './ShareButton'
import { decodePosition, encodePosition } from './share'
import { StrategyMaths } from './StrategyMaths'

const STORAGE_KEY = 'options-lab:strategy'
const HEAT_COLUMNS = 9

/** A link wins, then this visit's last position, then the example. */
function open(query: string): { position: Position; badLink: boolean } {
  const linked = query === '' ? null : decodePosition(query)
  if (linked) return { position: linked, badLink: false }
  let saved: Position | null = null
  try {
    saved = decodePosition(sessionStorage.getItem(STORAGE_KEY) ?? '')
  } catch {
    // Storage is blocked. The example still works.
  }
  return { position: (query === '' && saved) || EXAMPLE, badLink: query !== '' }
}

/** Null means "same as the position's own market". */
interface WhatIf {
  spot: number | null
  daysLeft: number | null
  volShift: number
}
const NO_CHANGE: WhatIf = { spot: null, daysLeft: null, volShift: 0 }

export function Strategy({ query }: { query: string }) {
  const [opened] = useState(() => open(query))
  const [position, setPosition] = useState(opened.position)
  const [badLink, setBadLink] = useState(opened.badLink)
  const [whatIf, setWhatIf] = useState(NO_CHANGE)

  const text = encodePosition(position)
  useEffect(() => {
    // Safari limits how often the address can change, so wait for a pause.
    const timer = setTimeout(() => {
      history.replaceState(null, '', `#strategy?${text}`)
      try {
        sessionStorage.setItem(STORAGE_KEY, text)
      } catch {
        // The address bar still holds the position.
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [text])

  const preset = matchPreset(position)
  const options = position.legs.filter((leg) => leg.instrument !== 'stock')
  const lowestVol = Math.min(...options.map((leg) => leg.vol), 50)

  const spot = whatIf.spot ?? position.spot
  const daysLeft = Math.min(whatIf.daysLeft ?? position.days, position.days)
  const volShift = Math.max(whatIf.volShift, -lowestVol)
  const isNow = spot === position.spot && daysLeft === position.days && volShift === 0

  const range = useMemo(() => priceRange(position), [position])
  const params = useMemo(() => {
    const strikes = position.legs.filter((leg) => leg.instrument !== 'stock').map((leg) => leg.strike)
    const steps = Array.from({ length: 101 }, (_, i) => range.low + ((range.high - range.low) * i) / 100)
    // Include the strikes so the corners are sharp, and the what-if price so
    // its dot sits exactly on the line.
    const extra = [...strikes, spot].filter((s) => s >= range.low && s <= range.high)
    const spots = [...new Set([...steps, ...extra])].sort((a, b) => a - b)
    const ticks = niceTicks(range.low, range.high, 14)
    const gap = (ticks[1] ?? Infinity) - (ticks[0] ?? 0)
    const heatSpots = [...ticks.filter((t) => t > 0 && Math.abs(t - position.spot) > gap / 3), position.spot]
    return {
      position: toEngine(position),
      spots,
      heatSpots: heatSpots.sort((a, b) => b - a),
      heatTimes: heatDays(position.days).map((d) => (position.days - d) / DAYS_PER_YEAR),
    }
  }, [position, range, spot])

  const { params: valued, result, error } = useEngine('position', {
    ...params,
    scenario: { spot, time: daysLeft / DAYS_PER_YEAR, volShift: volShift / 100 },
  })
  const summary = result?.summary
  const settled = valued !== null && JSON.stringify(valued.position) === JSON.stringify(params.position)

  function changeLeg(index: number, change: Partial<Leg>) {
    setPosition((old) => ({ ...old, legs: old.legs.map((leg, i) => (i === index ? { ...leg, ...change } : leg)) }))
  }

  /** While a preset is untouched, its strikes and share count follow the market. */
  function changeMarket(change: Partial<Position>) {
    setPosition((old) => {
      const next = { ...old, ...change }
      const follows = matchPreset(old)
      if (!follows || old.legs.some((leg) => leg.entry !== null)) return next
      const rebuilt = buildLegs(follows, next, 0)
      return { ...next, legs: rebuilt.map((leg, i) => ({ ...leg, vol: old.legs[i]!.vol })) }
    })
    setWhatIf(NO_CHANGE)
  }

  function choose(next: Preset) {
    setPosition((old) => ({ ...old, legs: buildLegs(next, old, options[0]?.vol ?? 25) }))
    setWhatIf(NO_CHANGE)
    setBadLink(false)
  }

  function addLeg() {
    const step = strikeStep(position.spot)
    const strike = Number((Math.max(1, Math.round(position.spot / step)) * step).toFixed(2))
    const leg: Leg = { side: 'buy', instrument: 'call', quantity: 1, strike, vol: options[0]?.vol ?? 25, entry: null }
    setPosition((old) => ({ ...old, legs: [...old.legs, leg] }))
  }

  const whenLabel = isNow || daysLeft === position.days ? 'today' : daysLeft === 0 ? 'at expiry' : `with ${inDays(daysLeft)} left`

  return (
    <>
      {badLink && (
        <div className="panel notice" role="alert">
          <p>That link is damaged or incomplete, so here is the example instead.</p>
          <button type="button" className="quiet-button" onClick={() => setBadLink(false)}>
            Dismiss
          </button>
        </div>
      )}
      <section className="panel presets" aria-labelledby="presets-title">
        <h2 id="presets-title" className="visually-hidden">
          Choose a strategy
        </h2>
        <div className="chips">
          {PRESETS.map((item) => (
            <button key={item.id} type="button" aria-pressed={preset?.id === item.id} onClick={() => choose(item)}>
              {item.name}
            </button>
          ))}
        </div>
        <p className="hint">{preset?.idea ?? 'Your own mix of legs. Choose a strategy above to start again.'}</p>
      </section>

      <div className="workbench">
        <section className="panel controls legs" aria-labelledby="legs-title">
          <h2 id="legs-title">
            Your <Term name="leg">legs</Term>
          </h2>
          <ol>
            {position.legs.map((leg, i) => (
              <LegEditor
                key={i}
                index={i}
                leg={leg}
                modelEntry={summary?.entries[i] ?? null}
                onChange={(change) => changeLeg(i, change)}
                onRemove={
                  position.legs.length > 1
                    ? () => setPosition((old) => ({ ...old, legs: old.legs.filter((_, at) => at !== i) }))
                    : null
                }
              />
            ))}
          </ol>
          {position.legs.length < MAX_LEGS ? (
            <button type="button" className="quiet-button" onClick={addLeg}>
              Add a leg
            </button>
          ) : (
            <p className="hint">That is the maximum of {MAX_LEGS} legs.</p>
          )}
          <h2>Market</h2>
          <div className="pair">
            <NumberField stacked label="Share price now" term="spot" prefix="$" value={position.spot} {...LIMITS.spot} onChange={(v) => changeMarket({ spot: v })} />
            <NumberField stacked label="Days to expiry" term="expiry" value={position.days} {...LIMITS.days} onChange={(v) => changeMarket({ days: v })} />
            <NumberField stacked label="Interest rate" term="rate" suffix="%" value={position.rate} {...LIMITS.rate} onChange={(v) => changeMarket({ rate: v })} />
            <NumberField stacked label="Dividend yield" term="dividend" suffix="%" value={position.dividend} {...LIMITS.dividend} onChange={(v) => changeMarket({ dividend: v })} />
            <NumberField stacked whole label="Shares per contract" term="multiplier" value={position.multiplier} {...LIMITS.multiplier} onChange={(v) => changeMarket({ multiplier: v })} />
          </div>
          <p className="hint">Every option here is European and shares one expiry date.</p>
        </section>

        <div className="results">
          <section className="panel headline" aria-labelledby="risk-title">
            <div className="title-row">
              <h2 id="risk-title">{preset?.name ?? 'Custom position'}: the risk at expiry</h2>
              <div className="actions">
                <SaveImage
                  name="options-lab-strategy.png"
                  card={
                    settled && result && summary && valued
                      ? () =>
                          strategyCard({
                            name: preset?.name ?? 'Custom position',
                            position,
                            summary,
                            spots: valued.spots,
                            atExpiry: result.atExpiry,
                            inScenario: result.inScenario,
                            scenarioName: isNow ? 'Today' : 'In a what-if',
                          })
                      : null
                  }
                />
                <ShareButton text={text} />
              </div>
            </div>
            {error && <EngineProblem message={error.message} fatal={error.code === null} />}
            {summary && !error && <Risk summary={summary} />}
            {!summary && !error && <p className="waiting">Working…</p>}
          </section>

          {result && valued && summary && !error && (
            <>
              <section className="panel" aria-labelledby="what-if-title">
                <div className="title-row">
                  <h2 id="what-if-title">What if…</h2>
                  {!isNow && (
                    <button type="button" className="quiet-button small" onClick={() => setWhatIf(NO_CHANGE)}>
                      Back to today
                    </button>
                  )}
                </div>
                <p className="outcome" data-testid="profit">
                  <Amount value={summary.profit} /> <Term name="profitLoss">profit or loss</Term> {whenLabel}, with the
                  share at {money(spot)}
                </p>
                <div className="sliders">
                  <NumberField
                    label="Share price"
                    term="spot"
                    prefix="$"
                    value={spot}
                    {...LIMITS.spot}
                    slider={{ min: range.sliderLow, max: range.sliderHigh, step: range.step }}
                    onChange={(v) => setWhatIf((old) => ({ ...old, spot: v }))}
                  />
                  <NumberField
                    label="Days left"
                    term="expiry"
                    value={daysLeft}
                    min={0}
                    max={position.days}
                    slider={{ min: 0, max: position.days, step: position.days > 5 ? 1 : 0.25 }}
                    onChange={(v) => setWhatIf((old) => ({ ...old, daysLeft: v }))}
                  />
                  <NumberField
                    label="Volatility change"
                    term="volShift"
                    suffix="pts"
                    value={volShift}
                    min={-lowestVol}
                    max={500}
                    slider={{ min: -lowestVol, max: 50, step: 1 }}
                    onChange={(v) => setWhatIf((old) => ({ ...old, volShift: v }))}
                  />
                </div>
                <LineChart
                  label="Profit or loss by share price"
                  xName="Share price"
                  x={valued.spots}
                  series={[
                    { name: 'At expiry', values: result.atExpiry, tone: 'quiet' },
                    { name: isNow ? 'Today' : 'In your what-if', values: result.inScenario, tone: 'accent' },
                  ]}
                  markers={[{ name: isNow ? 'Price now' : 'What-if price', x: valued.scenario.spot }]}
                  zeros={{ name: 'Break-even at expiry', at: summary.breakEvens }}
                  shade={{ series: 0, above: 'Profit', below: 'Loss' }}
                  formatX={money}
                  formatY={signedMoney}
                  formatTick={(v) => shortMoney(v, false)}
                  start={valued.scenario.spot}
                />
              </section>

              <Heatmap
                columns={valued.heatTimes.map((t) => valued.position.time * DAYS_PER_YEAR - t * DAYS_PER_YEAR)}
                spots={valued.heatSpots}
                values={result.heat}
                now={valued.position.spot}
                volShift={volShift}
              />

              <section className="panel" aria-labelledby="greeks-title">
                <h2 id="greeks-title">What moves it: the Greeks</h2>
                <p className="hint">For the whole position, {whenLabel}, with the share at {money(spot)}.</p>
                <GreekTiles greeks={toEverydayGreeks(summary.greeks)} digits={2} gammaDigits={2} />
              </section>
              <StrategyMaths position={position} summary={summary} />
            </>
          )}
        </div>
      </div>
    </>
  )
}

function Risk({ summary }: { summary: PositionSummary }) {
  const { cost, maxProfit, minProfit, breakEvens } = summary
  return (
    <>
      <dl className="stats">
        <div>
          <dt>
            <Term name="cost">{cost < 0 ? 'You receive now' : 'You pay now'}</Term>
          </dt>
          <dd data-testid="cost">{money(Math.abs(cost))}</dd>
        </div>
        <div>
          <dt>
            <Term name="maxProfit">Maximum profit</Term>
          </dt>
          <dd data-testid="max-profit">
            {maxProfit === Infinity ? 'Unlimited' : maxProfit < 0.005 ? 'None' : <Amount value={maxProfit} />}
          </dd>
        </div>
        <div>
          <dt>
            <Term name="maxLoss">Maximum loss</Term>
          </dt>
          <dd data-testid="max-loss">
            {minProfit === -Infinity ? 'Unlimited' : minProfit > -0.005 ? 'None' : <Amount value={minProfit} />}
          </dd>
        </div>
        <div>
          <dt>
            <Term name="breakeven">Break-even</Term>
          </dt>
          <dd data-testid="break-even">{breakEvens.length ? breakEvens.map(money).join(' and ') : 'None'}</dd>
        </div>
      </dl>
      <p className="summary">{inWords(summary)}</p>
    </>
  )
}

function inWords({ profitRanges, minProfit }: PositionSummary): string {
  if (profitRanges.length === 0) {
    return minProfit > -0.005
      ? 'Held to expiry, this position always ends exactly level.'
      : 'Held to expiry, this position cannot make money at any share price.'
  }
  const parts = profitRanges.map(({ from, to }) => {
    if (from === 0 && to === Infinity) return 'at any price'
    if (from === 0) return `below ${money(to)}`
    if (to === Infinity) return `above ${money(from)}`
    return `between ${money(from)} and ${money(to)}`
  })
  return `Held to expiry, this makes money if the share ends ${parts.join(', or ')}.`
}

/** Prices worth looking at: around the strikes, as far as the share might travel. */
function priceRange({ spot, days, legs }: Position) {
  const options = legs.filter((leg) => leg.instrument !== 'stock')
  const vol = options.length ? Math.max(...options.map((leg) => leg.vol)) / 100 : 0.25
  const reach = Math.max(0.12, Math.min(0.8, 2.5 * vol * Math.sqrt(days / DAYS_PER_YEAR)))
  const points = [spot, ...options.map((leg) => leg.strike)]
  const low = Math.max(spot / 1000, Math.min(...points) * (1 - reach))
  const high = Math.max(...points) * (1 + reach)
  const step = strikeStep(spot) / 10
  const snap = (value: number) => Number((Math.round(value / step) * step).toPrecision(10))
  return { low, high, step, sliderLow: Math.max(step, snap(low)), sliderHigh: snap(high) }
}

/** Whole days from now for the heatmap columns, from today to expiry. */
function heatDays(days: number): number[] {
  const columns = Array.from({ length: HEAT_COLUMNS }, (_, i) => (days * i) / (HEAT_COLUMNS - 1))
  return [...new Set(columns.map((d, i) => (i === HEAT_COLUMNS - 1 ? days : Math.round(d))))].filter((d) => d <= days)
}
