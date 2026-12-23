/**
 * Positions as short text for the address bar, for example
 * `s=100&d=45&r=4&q=1&m=100&legs=b1c100v25,s1c110v25p2.5`.
 *
 * Each leg is b or s (buy, sell), a quantity, c, p or s (call, put, share),
 * the strike, v and the volatility, then p and the price paid if it was typed
 * in. The text goes after the # in the link, which browsers never send to a server.
 */
import { type Leg, LIMITS, MAX_LEGS, type Position } from './position'

const LETTERS = { call: 'c', put: 'p', stock: 's' } as const
const INSTRUMENTS = { c: 'call', p: 'put', s: 'stock' } as const

export function encodePosition(p: Position): string {
  const legs = p.legs.map((leg) =>
    [
      leg.side === 'buy' ? 'b' : 's',
      leg.quantity,
      LETTERS[leg.instrument],
      leg.instrument === 'stock' ? '' : `${leg.strike}v${leg.vol}`,
      leg.entry === null ? '' : `p${leg.entry}`,
    ].join(''),
  )
  return `s=${p.spot}&d=${p.days}&r=${p.rate}&q=${p.dividend}&m=${p.multiplier}&legs=${legs.join(',')}`
}

const NUMBER = String.raw`\d{1,12}(?:\.\d{1,12})?`
const LEG = new RegExp(`^([bs])(\\d{1,9})(?:([cp])(${NUMBER})v(${NUMBER})|(s))(?:p(${NUMBER}))?$`)

/** Null if anything is missing, malformed or out of range. Links are untrusted. */
export function decodePosition(text: string): Position | null {
  const fields = new URLSearchParams(text)
  const read = (key: string, limit: { min: number; max: number }) => {
    const raw = fields.get(key) ?? ''
    return new RegExp(`^-?${NUMBER}$`).test(raw) ? inside(Number(raw), limit) : null
  }
  const spot = read('s', LIMITS.spot)
  const days = read('d', LIMITS.days)
  const rate = read('r', LIMITS.rate)
  const dividend = read('q', LIMITS.dividend)
  const multiplier = read('m', LIMITS.multiplier)
  const parts = (fields.get('legs') ?? '').split(',')
  if (spot === null || days === null || rate === null || dividend === null || multiplier === null) return null
  if (parts.length > MAX_LEGS || !Number.isInteger(multiplier)) return null

  const legs: Leg[] = []
  for (const part of parts) {
    const match = LEG.exec(part)
    if (!match) return null
    const [, side, quantity, option, strike, vol, share, entry] = match
    const leg: Leg = {
      side: side === 'b' ? 'buy' : 'sell',
      instrument: INSTRUMENTS[(option ?? share) as keyof typeof INSTRUMENTS],
      quantity: Number(quantity),
      strike: option ? Number(strike) : spot,
      vol: option ? Number(vol) : 25,
      entry: entry === undefined ? null : Number(entry),
    }
    const valid =
      inside(leg.quantity, LIMITS.quantity) !== null &&
      inside(leg.strike, LIMITS.strike) !== null &&
      inside(leg.vol, LIMITS.vol) !== null &&
      (leg.entry === null || inside(leg.entry, LIMITS.entry) !== null)
    if (!valid) return null
    legs.push(leg)
  }
  return { spot, days, rate, dividend, multiplier, legs }
}

function inside(value: number, { min, max }: { min: number; max: number }): number | null {
  return Number.isFinite(value) && value >= min && value <= max ? value : null
}
