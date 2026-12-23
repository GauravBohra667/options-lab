import { NumberField } from '../components/NumberField'
import { Segmented } from '../components/Segmented'
import { Term } from '../components/Term'
import type { Instrument } from '../engine/protocol'
import { describeLeg, type Leg, LIMITS } from './position'

interface Props {
  index: number
  leg: Leg
  /** What the engine used to open this leg. */
  modelEntry: number | null
  onChange(change: Partial<Leg>): void
  /** Null when this is the only leg. */
  onRemove: (() => void) | null
}

export function LegEditor({ index, leg, modelEntry, onChange, onRemove }: Props) {
  const isStock = leg.instrument === 'stock'
  const isBuy = leg.side === 'buy'
  const position = index + 1
  return (
    <li className="leg">
      <fieldset>
        <legend className="visually-hidden">
          Leg {position}: {describeLeg(leg)}
        </legend>
        <div className="leg-top">
          <Segmented
            legend={`Leg ${position}: buy or sell`}
            name={`side-${index}`}
            value={leg.side}
            onChange={(side) => onChange({ side })}
            options={[
              { value: 'buy', label: 'Buy' },
              { value: 'sell', label: 'Sell' },
            ]}
          />
          <select
            aria-label={`Leg ${position}: type`}
            value={leg.instrument}
            onChange={(event) => onChange({ instrument: event.target.value as Instrument, entry: null })}
          >
            <option value="call">Call</option>
            <option value="put">Put</option>
            <option value="stock">Shares</option>
          </select>
          {onRemove && (
            <button type="button" className="remove" aria-label={`Remove leg ${position}: ${describeLeg(leg)}`} onClick={onRemove}>
              ×
            </button>
          )}
        </div>
        <div className="pair">
          <NumberField
            stacked
            whole
            label={isStock ? 'Shares' : 'Contracts'}
            term="quantity"
            value={leg.quantity}
            {...LIMITS.quantity}
            onChange={(quantity) => onChange({ quantity })}
          />
          {!isStock && (
            <NumberField
              stacked
              label="Strike price"
              term="strike"
              prefix="$"
              value={leg.strike}
              {...LIMITS.strike}
              onChange={(strike) => onChange({ strike })}
            />
          )}
          {!isStock && (
            <NumberField
              stacked
              label="Volatility"
              term="volatility"
              suffix="%"
              value={leg.vol}
              {...LIMITS.vol}
              onChange={(vol) => onChange({ vol })}
            />
          )}
          <NumberField
            stacked
            label={isBuy ? 'Price paid' : 'Price received'}
            term="entry"
            prefix="$"
            value={leg.entry ?? Number((modelEntry ?? 0).toFixed(4))}
            {...LIMITS.entry}
            onChange={(entry) => onChange({ entry })}
          />
        </div>
        {leg.entry !== null && (
          <button type="button" className="link-button" onClick={() => onChange({ entry: null })}>
            Use the {isStock ? 'share price now' : 'model price'}
          </button>
        )}
        {!isBuy && !isStock && (
          <p className="hint">
            <Term name="sell">Selling</Term> pays you now and can cost you later.
          </p>
        )}
      </fieldset>
    </li>
  )
}
