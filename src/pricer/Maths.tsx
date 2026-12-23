import { Term } from '../components/Term'
import type { American, Contract, European } from '../engine/protocol'
import { money, number } from '../lib/format'

interface Props {
  contract: Contract
  european: European
  american: American | null
  steps: number
}

export function Maths({ contract: c, european: e, american, steps }: Props) {
  const isCall = c.kind === 'call'
  const n = (value: number, digits = 4) => number(value, digits)
  const sign = isCall ? '' : '\u2212'
  return (
    <details className="panel maths">
      <summary>
        <h2>Show the maths</h2>
      </summary>
      <h3>Black-Scholes-Merton</h3>
      <div className="formulas">
        <p>
          <i>d</i>
          <sub>1</sub> = [ ln(<i>S</i>/<i>K</i>) + (<i>r</i> − <i>q</i> + ½<i>σ</i>²)<i>T</i> ] / (<i>σ</i>√<i>T</i>) ={' '}
          <b>{n(e.d1)}</b>
        </p>
        <p>
          <i>d</i>
          <sub>2</sub> = <i>d</i>
          <sub>1</sub> − <i>σ</i>√<i>T</i> = <b>{n(e.d2)}</b>
        </p>
        <p>
          {isCall ? (
            <>
              Call = <i>S</i>e<sup>−qT</sup> N(<i>d</i>
              <sub>1</sub>) − <i>K</i>e<sup>−rT</sup> N(<i>d</i>
              <sub>2</sub>)
            </>
          ) : (
            <>
              Put = <i>K</i>e<sup>−rT</sup> N(−<i>d</i>
              <sub>2</sub>) − <i>S</i>e<sup>−qT</sup> N(−<i>d</i>
              <sub>1</sub>)
            </>
          )}{' '}
          = <b>{money(e.price)}</b>
        </p>
      </div>
      <dl className="working">
        <Row name="S, share price" value={money(c.spot)} />
        <Row name="K, strike" value={money(c.strike)} />
        <Row name="T, years (days ÷ 365)" value={n(c.time)} />
        <Row name="r, interest rate (continuous)" value={n(c.rate)} />
        <Row name="q, dividend yield (continuous)" value={n(c.dividend)} />
        <Row name="σ, volatility" value={n(c.vol)} />
        <Row
          name={`N(${sign}d₂), chance of finishing in the money*`}
          value={n(isCall ? e.probability2 : 1 - e.probability2)}
        />
      </dl>
      <p className="hint">* In the model’s risk-neutral world, which is a pricing tool and not a forecast.</p>

      {american && (
        <>
          <h3>American value</h3>
          <p>
            A <Term name="tree">binomial tree</Term> with {steps.toLocaleString('en-US')} steps prices both versions of
            the option. A <Term name="controlVariate">control variate</Term> then removes most of the tree’s error:
          </p>
          <dl className="working">
            <Row name="Tree, American" value={`$${n(american.treeAmerican)}`} />
            <Row name="Tree, European" value={`$${n(american.treeEuropean)}`} />
            <Row name="Exact European (formula above)" value={`$${n(american.european)}`} />
            <Row name="American − European + exact" value={`$${n(american.price)}`} />
          </dl>
          {american.usedForwardTree && (
            <p className="hint">
              Volatility is so low here that the usual tree would need an impossible probability, so the engine used one
              centred on the forward price.
            </p>
          )}
        </>
      )}

      <h3>Monte Carlo</h3>
      <div className="formulas">
        <p>
          Share at expiry = <i>S</i> exp[ (<i>r</i> − <i>q</i> − ½<i>σ</i>²)<i>T</i> + <i>σ</i>√<i>T</i> <i>Z</i> ], where{' '}
          <i>Z</i> is a random draw from the bell curve
        </p>
        <p>Price = average of e^(−rT) × payoff</p>
        <p>Standard error = spread of the results ÷ √(number of results)</p>
        <p>
          Antithetic: average the payoffs from <i>Z</i> and −<i>Z</i>, and count each pair as one result
        </p>
        <p>
          Control variate: average payoff − <i>b</i> × (average share value − <i>S</i>e<sup>−qT</sup>)
        </p>
      </div>
      <p>
        <i>b</i> is the slope of the best straight line through the simulated payoffs and share values. It is measured from
        the same paths, which adds a bias far smaller than the standard error. Draws are seeded, so the same seed always
        gives the same answer.
      </p>

      <h3>What the model assumes</h3>
      <ul>
        <li>The share price moves smoothly and randomly. It never jumps, but real prices do.</li>
        <li>Volatility, interest rate and dividend yield stay fixed until expiry.</li>
        <li>Dividends are paid continuously, not on set dates.</li>
        <li>Trading is free, instant and possible at any size.</li>
      </ul>
      <p className="hint">
        Real markets break all of these, so treat the result as a reference point and not as the price you will get.
      </p>
    </details>
  )
}

function Row({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  )
}
