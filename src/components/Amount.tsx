import { signedMoney } from '../lib/format'

/** Direction as an arrow and a sign, with colour only as a bonus. */
export function Amount({ value }: { value: number }) {
  const flat = Math.abs(value) < 0.005
  return (
    <strong className={flat ? 'amount' : `amount ${value > 0 ? 'gain' : 'lost'}`}>
      {!flat && (
        <span className={value > 0 ? 'up' : 'down'} aria-hidden="true">
          {value > 0 ? '▲' : '▼'}
        </span>
      )}
      {signedMoney(value)}
    </strong>
  )
}
