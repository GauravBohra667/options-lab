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

export function number(value: number, decimals: number): string {
  if (Number.isNaN(value)) return 'Undefined'
  if (!Number.isFinite(value)) return value > 0 ? '\u221e' : `${MINUS}\u221e`
  return fixed(value, decimals)
}

export const percent = (value: number, decimals = 1) => `${number(value, decimals)}%`

export function days(value: number): string {
  return `${value.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${value === 1 ? 'day' : 'days'}`
}
