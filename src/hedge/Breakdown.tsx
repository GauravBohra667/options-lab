import { Term } from '../components/Term'
import type { ProfitParts } from '../engine/protocol'
import { signedMoney } from '../lib/format'
import type { TermKey } from '../lib/glossary'

interface Props {
  path: ProfitParts
  /** Null until the simulation has results. */
  average: ProfitParts | null
  averageOf: number
  hasDividend: boolean
  hasJumps: boolean
}

type Row = { term: TermKey; name: string; note: string; of(parts: ProfitParts): number }

const ROWS: Row[] = [
  { term: 'deltaProfit', name: 'Delta', note: 'direction the hedge missed', of: (p) => p.optionDelta + p.hedgeDelta },
  { term: 'gammaProfit', name: 'Gamma', note: 'the share’s swings', of: (p) => p.gamma },
  { term: 'jumpProfit', name: 'Jumps', note: 'sudden leaps', of: (p) => p.jump },
  { term: 'thetaProfit', name: 'Theta', note: 'time passing', of: (p) => p.theta },
  { term: 'interestProfit', name: 'Interest', note: 'on cash', of: (p) => p.interest },
  { term: 'dividendProfit', name: 'Dividends', note: 'on the hedge', of: (p) => p.dividends },
  { term: 'costProfit', name: 'Trading costs', note: 'on share trades', of: (p) => p.costs },
  { term: 'remainder', name: 'Remainder', note: 'what the Greeks miss', of: (p) => p.remainder },
]

const total = (parts: ProfitParts) => ROWS.reduce((sum, row) => sum + row.of(parts), 0)

export function Breakdown({ path, average, averageOf, hasDividend, hasJumps }: Props) {
  const rows = ROWS.filter((row) => (hasDividend || row.term !== 'dividendProfit') && (hasJumps || row.term !== 'jumpProfit'))
  const largest = Math.max(...rows.map((row) => Math.abs(row.of(path))), 0.01)
  return (
    <table className="breakdown">
      <caption className="visually-hidden">Where the profit or loss came from</caption>
      <thead>
        <tr>
          <th scope="col">Part</th>
          <td aria-hidden="true" className="bar-cell" />
          <th scope="col">This path</th>
          <th scope="col">Average of {averageOf.toLocaleString('en-US')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const value = row.of(path)
          const size = (Math.abs(value) / largest) * 50
          return (
            <tr key={row.name}>
              <th scope="row">
                <Term name={row.term}>{row.name}</Term>
                <span className="note">{row.note}</span>
              </th>
              <td aria-hidden="true" className="bar-cell">
                <span className="bar-track">
                  <span
                    className={value < 0 ? 'bar-down' : 'bar-up'}
                    style={{ width: `${size}%`, left: value < 0 ? `${50 - size}%` : '50%' }}
                  />
                </span>
              </td>
              <td>{signedMoney(value)}</td>
              <td>{average ? signedMoney(row.of(average)) : '…'}</td>
            </tr>
          )
        })}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">Total</th>
          <td aria-hidden="true" className="bar-cell" />
          <td data-testid="path-total">{signedMoney(total(path))}</td>
          <td data-testid="average-total">{average ? signedMoney(total(average)) : '…'}</td>
        </tr>
      </tfoot>
    </table>
  )
}
