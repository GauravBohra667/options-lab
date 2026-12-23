import { type ChangeEvent, useEffect, useMemo, useState } from 'react'
import { EngineProblem } from '../components/EngineProblem'
import { NumberField } from '../components/NumberField'
import { Segmented } from '../components/Segmented'
import { Term } from '../components/Term'
import { type EngineMarket, type EngineQuote, FLAG, type QuoteCheck } from '../engine/protocol'
import { useEngine } from '../engine/useEngine'
import { days as inDays, money, percent } from '../lib/format'
import { DAYS_PER_YEAR } from '../lib/units'
import { CsvError, MAX_BYTES, type ParsedChain, parseChain } from './csv'
import { ARBITRAGE, DOUBTFUL, type Issue, listIssues, nameOf, strikeText } from './issues'
import { atTheMoney, describeShape, type Side, smilePoints } from './shape'
import { SmileChart } from './SmileChart'
import sample from './synthetic-sample.csv?raw'

const STORAGE_KEY = 'options-lab:chain'
const SHOWN = 12

interface Source {
  text: string
  name: string
  spot: number
  rate: number
  dividend: number
  /** When the prices were taken, as YYYY-MM-DD. Only used for files with dates. */
  date: string
}

function localDate() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

const SAMPLE: Source = { text: sample, name: 'synthetic-sample.csv', spot: 100, rate: 4, dividend: 1, date: localDate() }

function restore(): Source {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null') as Source | null
    const matches = saved && Object.entries(SAMPLE).every(([key, value]) => typeof saved[key as keyof Source] === typeof value)
    if (!matches) return SAMPLE
    parseChain(saved.text, saved.date)
    return saved
  } catch {
    return SAMPLE
  }
}

export function Smile() {
  const [source, setSource] = useState(restore)
  const [problem, setProblem] = useState<string | null>(null)
  const [pasted, setPasted] = useState('')
  const [days, setDays] = useState<number | null>(null)
  const [side, setSide] = useState<Side>('both')
  const isSample = source.text === sample

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(source))
    } catch {
      // Too big to keep, or storage is blocked. It only matters on a reload.
    }
  }, [source])

  const chain = useMemo(() => tryParse(source.text, source.date), [source.text, source.date])
  const params = useMemo(() => {
    if (chain instanceof CsvError) return null
    const market: EngineMarket = { spot: source.spot, rate: source.rate / 100, dividend: source.dividend / 100 }
    const quotes: EngineQuote[] = chain.quotes.map(({ kind, strike, days: d, bid, ask }) => ({ kind, strike, time: d / DAYS_PER_YEAR, bid, ask }))
    return { market, quotes }
  }, [chain, source.spot, source.rate, source.dividend])
  const { params: shown, result: checks, error } = useEngine('chain', params)

  function load(text: string, name: string) {
    const parsed = tryParse(text, source.date)
    if (parsed instanceof CsvError) {
      setProblem(`${name} was not loaded. ${parsed.message}`)
      return
    }
    setProblem(null)
    setDays(null)
    setSource((old) => ({ ...old, text, name, spot: parsed.spot ?? old.spot }))
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target
    const file = input.files?.[0]
    if (!file) return
    if (file.size > MAX_BYTES) setProblem(`${file.name} was not loaded. It is bigger than ${MAX_BYTES / 1e6} MB.`)
    else load(await file.text(), file.name)
    // So choosing the same file again, after fixing it, still counts.
    input.value = ''
  }

  const set = (key: 'spot' | 'rate' | 'dividend') => (value: number) => setSource((old) => ({ ...old, [key]: value }))

  return (
    <div className="workbench">
      <section className="panel controls" aria-labelledby="data-title">
        <h2 id="data-title">
          Your option <Term name="chain">chain</Term>
        </h2>
        <p className="source" data-testid="source">
          {isSample ? (
            <>
              <strong className="badge">Synthetic sample</strong> Made-up prices with six planted mistakes. Not market data.
            </>
          ) : (
            <>
              <strong>{source.name}</strong>
              {!(chain instanceof CsvError) && ` ${chain.quotes.length.toLocaleString('en-US')} quotes`}
            </>
          )}
        </p>
        <label className="accent-button file">
          Open a CSV file
          <input type="file" accept=".csv,.txt,text/csv,text/plain" className="visually-hidden" onChange={(event) => void onFile(event)} />
        </label>
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
        <details className="more">
          <summary>Paste instead</summary>
          <textarea
            aria-label="CSV text"
            rows={5}
            spellCheck={false}
            placeholder={'type,strike,days,bid,ask\ncall,100,30,2.40,2.50'}
            value={pasted}
            onChange={(event) => setPasted(event.target.value)}
          />
          <button type="button" className="quiet-button" disabled={pasted.trim() === ''} onClick={() => load(pasted, 'Pasted text')}>
            Use this text
          </button>
        </details>
        <details className="more">
          <summary>What the file needs</summary>
          <p className="hint format">
            One option per row, with column names on the first line: type, strike, days (or expiry), bid and ask. A column
            called underlying sets the share price. The file is read in your browser and never sent anywhere.
          </p>
          <a className="link" href={`data:text/csv;charset=utf-8,${encodeURIComponent(sample)}`} download="synthetic-sample.csv">
            Download the sample as a template
          </a>
        </details>
        {!isSample && (
          <button
            type="button"
            className="quiet-button"
            onClick={() => {
              setSource({ ...SAMPLE, date: localDate() })
              setProblem(null)
              setDays(null)
            }}
          >
            Back to the sample
          </button>
        )}
        <h2>Market when quoted</h2>
        <NumberField label="Share price" term="spot" prefix="$" value={source.spot} min={0.01} max={1_000_000} onChange={set('spot')} />
        <NumberField label="Interest rate" term="rate" suffix="%" value={source.rate} min={-20} max={100} onChange={set('rate')} />
        <NumberField label="Dividend yield" term="dividend" suffix="%" value={source.dividend} min={0} max={100} onChange={set('dividend')} />
        {!(chain instanceof CsvError) && chain.usedDate && (
          <div className="field-head">
            <label htmlFor="quote-date">Prices taken on</label>
            <input
              id="quote-date"
              type="date"
              className="date"
              value={source.date}
              onChange={(event) => {
                const date = event.target.value
                if (!date) return
                const parsed = tryParse(source.text, date)
                if (parsed instanceof CsvError) setProblem(`That date does not work for this file. ${parsed.message}`)
                else {
                  setProblem(null)
                  setDays(null)
                  setSource((old) => ({ ...old, date }))
                }
              }}
            />
          </div>
        )}
      </section>

      <div className="results">
        {error && (
          <section className="panel headline">
            <EngineProblem message={error.message} fatal={error.code === null} />
          </section>
        )}
        {!error && !checks && (
          <section className="panel headline">
            <p className="waiting">Working…</p>
          </section>
        )}
        {!error && checks && shown && !(chain instanceof CsvError) && (
          <Report quotes={shown.quotes} spot={shown.market.spot} checks={checks} chain={chain} isSample={isSample} onSpot={set('spot')} days={days} onDays={setDays} side={side} onSide={setSide} />
        )}
      </div>
    </div>
  )
}

function tryParse(text: string, date: string): ParsedChain | CsvError {
  try {
    return parseChain(text, date)
  } catch (error) {
    if (error instanceof CsvError) return error
    throw error
  }
}

interface ReportProps {
  quotes: EngineQuote[]
  spot: number
  checks: QuoteCheck[]
  chain: ParsedChain
  isSample: boolean
  onSpot(spot: number): void
  days: number | null
  onDays(days: number): void
  side: Side
  onSide(side: Side): void
}

const toDays = (time: number) => Math.round(time * DAYS_PER_YEAR * 100) / 100

function Report({ quotes, spot, checks, chain, isSample, onSpot, days, onDays, side, onSide }: ReportProps) {
  const expiries = useMemo(() => [...new Set(quotes.map((q) => q.time))].sort((a, b) => a - b), [quotes])
  const time = expiries.find((t) => toDays(t) === days) ?? expiries[0]!
  const points = useMemo(() => smilePoints(quotes, checks, time, side), [quotes, checks, time, side])
  const issues = useMemo(() => listIssues(quotes, checks), [quotes, checks])

  const inExpiry = quotes.flatMap((quote, i) => (quote.time === time ? [i] : []))
  const first = checks[inExpiry[0]!]!
  const forward = first.quotedForward ?? first.forward
  const middle = atTheMoney(points, forward)

  // A wrong share price or rate makes nearly every quote look wrong. Say that
  // once, instead of listing hundreds of false alarms.
  const mismatched = expiries.flatMap((t) => {
    const check = checks[quotes.findIndex((q) => q.time === t)]!
    const off = check.quotedForward !== null && Math.abs(check.quotedForward / check.forward - 1) > 0.004
    return off ? [{ time: t, ours: check.forward, theirs: check.quotedForward! }] : []
  })
  const wrongMarket = new Set(mismatched.map((m) => m.time))
  const listed = issues.filter((issue) => !(issue.needsMarket && wrongMarket.has(quotes[issue.quote]!.time)))

  const mismatch = mismatched[0]
  // With the same rate and dividend, the forward moves in step with the share.
  const fittingSpot = mismatch ? Number(((spot * mismatch.theirs) / mismatch.ours).toFixed(2)) : 0

  const doubtful = checks.filter((c) => c.flags & DOUBTFUL).length
  const arbitrage = listed.filter((issue) => issue.kind === 'arbitrage').length

  return (
    <>
      <section className="panel headline" aria-labelledby="smile-title">
        <h2 id="smile-title">
          The <Term name="smile">smile</Term>: implied volatility by strike
          {isSample && <span className="badge inline">Synthetic sample</span>}
        </h2>
        <div className="chips expiries" role="group" aria-label="Expiry">
          {expiries.map((t) => (
            <button key={t} type="button" aria-pressed={t === time} onClick={() => onDays(toDays(t))}>
              {inDays(toDays(t))}
            </button>
          ))}
        </div>
        <p className="outcome">
          <strong className="amount" data-testid="middle">
            {middle === null ? '–' : percent(middle)}
          </strong>
          <Term name="impliedVol">implied volatility</Term> near the share price
        </p>
        <p className="summary" data-testid="shape">
          {describeShape(points, middle)}
        </p>
        <Segmented<Side>
          legend="Options to plot"
          name="side"
          value={side}
          onChange={onSide}
          options={[
            { value: 'both', label: 'Cleanest' },
            { value: 'call', label: 'Calls' },
            { value: 'put', label: 'Puts' },
          ]}
        />
        <p className="hint side-hint">
          {side === 'both' ? (
            <>
              Uses <Term name="outOfTheMoney">out-of-the-money</Term> options: puts on the left and calls on the right.
            </>
          ) : (
            'With fair prices, calls and puts at the same strike have the same implied volatility.'
          )}
        </p>
        {points.length > 0 ? (
          <SmileChart points={points} spot={spot} middle={middle} nameOf={(p) => nameOf(quotes[p.quote]!)} formatStrike={strikeText} />
        ) : (
          <p className="hint">No option here has an implied volatility to plot.</p>
        )}
      </section>

      <section className="panel" aria-labelledby="issues-title">
        <h2 id="issues-title">What looks wrong</h2>
        <dl className="stats">
          <div>
            <dt>Quotes read</dt>
            <dd data-testid="read">{quotes.length.toLocaleString('en-US')}</dd>
          </div>
          <div>
            <dt>Doubtful</dt>
            <dd data-testid="doubtful">{doubtful.toLocaleString('en-US')}</dd>
          </div>
          <div>
            <dt>
              <Term name="arbitrage">Arbitrage</Term> found
            </dt>
            <dd data-testid="arbitrage">{arbitrage.toLocaleString('en-US')}</dd>
          </div>
        </dl>
        {mismatch && (
          <div className="callout" data-testid="mismatch">
            <p>
              <strong>Check your share price, interest rate and dividend.</strong> For {inDays(toDays(mismatch.time))}, the
              calls and puts fit a <Term name="forward">forward price</Term> of {money(mismatch.theirs)}, but your inputs
              give {money(mismatch.ours)}.
              {mismatched.length > 1 && ` ${mismatched.length} expiry dates disagree.`} Checks that rely on them are hidden
              until they match.
            </p>
            {fittingSpot >= 0.01 && fittingSpot <= 1_000_000 && (
              <button type="button" className="quiet-button small" onClick={() => onSpot(fittingSpot)}>
                Use a share price of {money(fittingSpot)}
              </button>
            )}
          </div>
        )}
        {chain.singlePrice && (
          <p className="callout">
            This file has one price per option, not a bid and an ask. Prices from different moments can look like
            arbitrage when they are not.
          </p>
        )}
        <Issues issues={listed} quotes={quotes} />
        {chain.skipped.length > 0 && (
          <details className="table-view" data-testid="skipped">
            <summary>
              {chain.skipped.length.toLocaleString('en-US')} {chain.skipped.length === 1 ? 'row was' : 'rows were'} skipped
            </summary>
            <ul className="reasons">
              {chain.skipped.slice(0, 50).map((row) => (
                <li key={row.line}>
                  Line {row.line}: {row.reason}
                </li>
              ))}
            </ul>
          </details>
        )}
        <details className="table-view">
          <summary>All quotes for {inDays(toDays(time))}</summary>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="All quotes for this expiry">
            <table>
              <thead>
                <tr>
                  <th scope="col">Option</th>
                  <th scope="col">Bid</th>
                  <th scope="col">Ask</th>
                  <th scope="col">Implied vol</th>
                  <th scope="col">Check</th>
                </tr>
              </thead>
              <tbody>
                {inExpiry.map((i) => (
                  <tr key={i}>
                    <th scope="row">{nameOf(quotes[i]!)}</th>
                    <td>{money(quotes[i]!.bid)}</td>
                    <td>{money(quotes[i]!.ask)}</td>
                    <td>{checks[i]!.midVol === null ? '–' : percent(checks[i]!.midVol * 100)}</td>
                    <td>{status(checks[i]!.flags)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
      <SmileMaths />
    </>
  )
}

function status(flags: number): string {
  if (flags & ARBITRAGE) return 'Arbitrage'
  if (flags & DOUBTFUL) return 'Doubtful'
  return flags & FLAG.noVol ? 'No vol' : 'OK'
}

function Issues({ issues, quotes }: { issues: Issue[]; quotes: EngineQuote[] }) {
  const [all, setAll] = useState(false)
  if (issues.length === 0) return <p className="hint">Nothing. Every quote passes every check.</p>
  const visible = all ? issues : issues.slice(0, SHOWN)
  return (
    <>
      <ul className="issues">
        {visible.map((issue) => (
          <li key={`${issue.quote}${issue.title}`}>
            <span className="issue-kind">{issue.kind === 'arbitrage' ? 'Arbitrage' : 'Bad quote'}</span>
            <div>
              <strong>{issue.title}</strong> <span className="hint">{inDays(toDays(quotes[issue.quote]!.time))}</span>
              <p>{issue.detail}</p>
            </div>
          </li>
        ))}
      </ul>
      {issues.length > SHOWN && !all && (
        <button type="button" className="quiet-button small" onClick={() => setAll(true)}>
          Show all {issues.length.toLocaleString('en-US')}
        </button>
      )}
      <p className="hint">One wrong price can fail several checks. When two quotes clash, either could be the mistake, so both are left off
        the smile.</p>
    </>
  )
}

function SmileMaths() {
  return (
    <details className="panel maths">
      <summary>
        <h2>Show the maths</h2>
      </summary>
      <p>
        Each point is the volatility that makes the Black-Scholes-Merton price equal the middle of the quote. S is the
        share price, K a strike, T the years to expiry, r the interest rate and q the dividend yield.
      </p>
      <h3>The arbitrage checks</h3>
      <div className="formulas">
        <p>Minimum: a call is worth at least S e^(−qT) − K e^(−rT), and a put at least the reverse</p>
        <p>Maximum: a call is worth at most S e^(−qT), and a put at most K e^(−rT)</p>
        <p>Order: a call never gains value as the strike rises, and a put never loses it</p>
        <p>Spread: two strikes never differ in price by more than (K₂ − K₁) e^(−rT)</p>
        <p>Butterfly: a price is never above the straight line between two other strikes</p>
        <p>Parity: call − put = S e^(−qT) − K e^(−rT)</p>
      </div>
      <p>Each one buys at the ask and sells at the bid, so an ordinary gap between them never sets off an alarm.</p>
      <h3>What to watch for</h3>
      <ul>
        <li>
          Options are treated as European. Options on single US shares are American and can be used early, so their puts,
          and calls near a dividend, can look wrong here when they are fine.
        </li>
        <li>Different expiries are not checked against each other.</li>
        <li>Trading costs are ignored, so a tiny violation may not be worth anything.</li>
        <li>A very wide spread means more than half the middle price, and more than 0.25% of the share price.</li>
        <li>A wrong share price, interest rate or dividend bends the smile and sets off the parity check.</li>
      </ul>
    </details>
  )
}
