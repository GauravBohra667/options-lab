const MINUS = '\u2212'

function fixed(value: number, decimals: number) {
  const text = Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
  // Never show "-0.00".
  const isZero = !/[1-9]/.test(text)
  return (value < 0 && !isZero ? MINUS : '') + text
}

/** Dollars and cents, with extra digits for prices under a cent. */
export function money(value: number): string {
  const size = Math.abs(value)
  const sign = value < 0 ? MINUS : ''
  if (size === 0 || size >= 0.005) return `${sign}$${fixed(size, 2)}`
  if (size < 0.000001) return `under $0.000001`
  return `${sign}$${size.toFixed(Math.min(7, 1 - Math.floor(Math.log10(size))))}`
}

/** Money with a sign on both sides, so profit and loss never rely on colour. */
export function signedMoney(value: number): string {
  // Half a cent of profit is rounding, not a result.
  if (Math.abs(value) < 0.005) return '$0.00'
  return value > 0 ? `+${money(value)}` : money(value)
}

/** A short signed amount for tight spaces: +$85, \u2212$1.2K. */
export function shortMoney(value: number, signed = true): string {
  const size = Math.abs(value)
  const text = size.toLocaleString('en-US', {
    notation: size >= 10_000 ? 'compact' : 'standard',
    maximumFractionDigits: size >= 10_000 ? 1 : size >= 10 ? 0 : size >= 1 ? 1 : 2,
  })
  if (text === '0') return '$0'
  return `${value < 0 ? MINUS : signed ? '+' : ''}$${text}`
}

export function number(value: number, decimals: number): string {
  if (Number.isNaN(value)) return 'Undefined'
  if (!Number.isFinite(value)) return value > 0 ? '\u221e' : `${MINUS}\u221e`
  return fixed(value, decimals)
}

export const percent = (value: number, decimals = 1) => `${number(value, decimals)}%`

/** A share of many results. Says 0% or 100% only when that is exactly true. */
export function portion(value: number): string {
  if (value === 0 || value === 1) return percent(value * 100, 0)
  return percent(Math.min(99.9, Math.max(0.1, value * 100)))
}

export function days(value: number): string {
  return `${value.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${value === 1 ? 'day' : 'days'}`
}
