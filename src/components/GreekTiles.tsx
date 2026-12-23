import { number } from '../lib/format'
import type { EverydayGreeks } from '../lib/units'
import { Term } from './Term'

interface Props {
  greeks: EverydayGreeks
  /** Decimal places for the dollar figures. */
  digits?: number
  gammaDigits?: number
}

export function GreekTiles({ greeks, digits = 3, gammaDigits = 4 }: Props) {
  const undefinedNote = 'Undefined exactly at the strike with no time or volatility left'
  const tiles = [
    { term: 'delta', name: 'Delta', value: greeks.delta, digits, unit: '$ per $1 rise in the share' },
    { term: 'gamma', name: 'Gamma', value: greeks.gamma, digits: gammaDigits, unit: 'change in delta per $1 rise' },
    { term: 'vega', name: 'Vega', value: greeks.vega, digits, unit: '$ per 1 point rise in volatility' },
    { term: 'theta', name: 'Theta', value: greeks.theta, digits, unit: '$ per calendar day' },
    { term: 'rho', name: 'Rho', value: greeks.rho, digits, unit: '$ per 1 point rise in interest rate' },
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
