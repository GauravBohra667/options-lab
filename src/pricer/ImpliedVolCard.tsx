import { useState } from 'react'
import { NumberField } from '../components/NumberField'
import { Term } from '../components/Term'
import { useEngine } from '../engine/useEngine'
import { money, percent } from '../lib/format'
import { type Inputs, toContract } from '../lib/units'

export function ImpliedVolCard({ inputs, modelPrice }: { inputs: Inputs; modelPrice: number | null }) {
  const [typed, setTyped] = useState<number | null>(null)
  // Until someone types a price, suggest one 10% above the model's, so the
  // card always shows a worked example.
  const suggested = modelPrice === null ? null : Math.max(0.01, Math.round(modelPrice * 110) / 100)
  const marketPrice = typed ?? suggested
  const { result, error } = useEngine(
    'impliedVol',
    marketPrice === null ? null : { contract: toContract(inputs), marketPrice },
  )

  return (
    <section className="panel" aria-labelledby="iv-title">
      <h2 id="iv-title">
        What does the market expect? <Term name="impliedVol">Implied volatility</Term>
      </h2>
      <p className="hint">
        Enter the price you see in the market. The solver works backwards to the volatility behind it.
        {inputs.style === 'american' && ' It treats the option as European.'}
      </p>
      <div className="iv">
        <NumberField
          label="Market price"
          term="marketPrice"
          prefix="$"
          value={marketPrice ?? 0}
          min={0}
          max={1_000_000}
          onChange={setTyped}
        />
        <div className="iv-answer" aria-live="polite">
          {error && (
            <p className="problem" data-testid="iv-error">
              {error.message}
            </p>
          )}
          {result && !error && marketPrice !== null && (
            <>
              <p className="iv-value" data-testid="iv">
                {percent(result.vol * 100, 2)}
              </p>
              <p className="hint">
                {compare(result.vol * 100, inputs.vol)} Found in {result.newtonSteps}{' '}
                <Term name="newton">Newton</Term> {result.newtonSteps === 1 ? 'step' : 'steps'}
                {result.bisectionSteps > 0 && (
                  <>
                    {' '}
                    and {result.bisectionSteps} <Term name="bisection">bisection</Term>{' '}
                    {result.bisectionSteps === 1 ? 'step' : 'steps'}
                  </>
                )}
                .{' '}
                {0.01 / result.vega > 0.01 &&
                  `Treat it with care: a ${money(0.01)} change in price would move this by about ${percent((0.01 / result.vega) * 100)}.`}
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  )
}

function compare(implied: number, assumed: number) {
  const gap = implied - assumed
  if (Math.abs(gap) < 0.05) return `In line with your ${percent(assumed, 1)}.`
  return `That is ${percent(Math.abs(gap)).replace('%', '')} points ${gap > 0 ? 'above' : 'below'} your ${percent(assumed, 1)}, so the market is pricing in ${gap > 0 ? 'more' : 'less'} movement than you are.`
}
