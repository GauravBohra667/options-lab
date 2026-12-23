import type { EngineQuote, QuoteCheck } from '../engine/protocol'
import { percent } from '../lib/format'
import { DOUBTFUL } from './issues'

export interface Point {
  /** Position in the list of quotes. */
  quote: number
  strike: number
  /** Percentages. Bid and ask are null where no volatility fits. */
  vol: number
  low: number | null
  high: number | null
  trusted: boolean
}

export type Side = 'both' | 'call' | 'put'

/** The points to plot for one expiry, by strike. */
export function smilePoints(quotes: EngineQuote[], checks: QuoteCheck[], time: number, side: Side): Point[] {
  const points = quotes.flatMap((quote, i): Point[] => {
    const check = checks[i]!
    if (quote.time !== time || check.midVol === null) return []
    if (side === 'both') {
      // Out-of-the-money options only: they carry the cleanest information.
      const forward = check.quotedForward ?? check.forward
      if (quote.kind !== (quote.strike < forward ? 'put' : 'call')) return []
    } else if (quote.kind !== side) return []
    const toPercent = (vol: number | null) => (vol === null ? null : vol * 100)
    return [
      {
        quote: i,
        strike: quote.strike,
        vol: check.midVol * 100,
        low: toPercent(check.bidVol),
        high: toPercent(check.askVol),
        trusted: (check.flags & DOUBTFUL) === 0,
      },
    ]
  })
  return points.sort((a, b) => a.strike - b.strike)
}

/** Volatility at the forward price, read off the line between points. */
export function atTheMoney(points: Point[], forward: number): number | null {
  const good = points.filter((p) => p.trusted)
  const right = good.findIndex((p) => p.strike >= forward)
  if (right <= 0) return right === 0 && good[0]!.strike === forward ? good[0]!.vol : null
  const [a, b] = [good[right - 1]!, good[right]!]
  return a.vol + ((forward - a.strike) / (b.strike - a.strike)) * (b.vol - a.vol)
}

/** What the line looks like and what it usually means. */
export function describeShape(points: Point[], middle: number | null): string {
  const good = points.filter((p) => p.trusted)
  if (good.length < 3 || middle === null) return 'There are too few reliable quotes on both sides of the share price to describe a shape.'
  const [low, high] = [good[0]!, good[good.length - 1]!]
  const [left, right] = [low.vol - middle, high.vol - middle]
  const ends = `It is ${percent(low.vol)} at the lowest strike, ${percent(middle)} near the share price and ${percent(high.vol)} at the highest.`
  if (left > 1 && right > 1) {
    const tilt = left > right + 1 ? ' The left side is higher, so protection against falls costs the most.' : ''
    return `This is a smile. ${ends} The market charges extra for big moves in either direction.${tilt}`
  }
  if (left > 1) return `This is a skew, falling to the right. ${ends} The market charges extra for protection against a fall in the share.`
  if (right > 1) return `This is a skew, rising to the right. ${ends} The market charges extra for options that pay if the share jumps up.`
  if (left < -1 && right < -1) return `This is an upside-down smile. ${ends} That is unusual, and can mean the market expects one big move either way.`
  return `This is nearly flat, as the basic model assumes. ${ends}`
}
