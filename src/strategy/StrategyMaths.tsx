import type { PositionSummary } from '../engine/protocol'
import { money, signedMoney } from '../lib/format'
import { describeLeg, type Position } from './position'

export function StrategyMaths({ position, summary }: { position: Position; summary: PositionSummary }) {
  return (
    <details className="panel maths">
      <summary>
        <h2>Show the maths</h2>
      </summary>
      <h3>Profit or loss in your what-if</h3>
      <div className="formulas">
        <p>
          Profit = Σ shares × (value now − price when opened) = <b>{signedMoney(summary.profit)}</b>
        </p>
      </div>
      <p className="hint">
        Shares are contracts × {position.multiplier.toLocaleString('en-US')} for options, and count as negative when sold.
      </p>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Profit or loss of each leg">
        <table>
          <thead>
            <tr>
              <th scope="col">Leg</th>
              <th scope="col">Opened at</th>
              <th scope="col">Value now</th>
              <th scope="col">Profit</th>
            </tr>
          </thead>
          <tbody>
            {position.legs.map((leg, i) => {
              const opened = summary.entries[i]
              const value = summary.legValues[i]
              if (opened === undefined || value === undefined) return null
              const shares =
                leg.quantity * (leg.instrument === 'stock' ? 1 : position.multiplier) * (leg.side === 'buy' ? 1 : -1)
              return (
                <tr key={i}>
                  <th scope="row">{describeLeg(leg)}</th>
                  <td>{money(opened)}</td>
                  <td>{money(value)}</td>
                  <td>{signedMoney(shares * (value - opened))}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <h3>Limits and break-evens</h3>
      <p>
        At expiry, profit is made of straight lines that bend only at the strikes. The engine checks every bend, a share
        price of zero, and the slope beyond the highest strike. That covers every possible price, so “unlimited” means
        the line really does continue forever.
      </p>
      <h3>What the model assumes</h3>
      <ul>
        <li>Before expiry, each option is valued with Black-Scholes-Merton and its own volatility.</li>
        <li>Options are European. Sold American options can be exercised against you early.</li>
        <li>Profit ignores trading costs, tax, margin, interest on the cash paid or received, and dividends on shares.</li>
        <li>A volatility change moves every option by the same number of points. Real markets rarely do.</li>
      </ul>
    </details>
  )
}
