import { type EngineQuote, FLAG, type QuoteCheck } from '../engine/protocol'
import { money } from '../lib/format'

const { crossed, duplicate, belowMinimum, aboveMaximum, order, spread, butterfly, parity, wide, noBid, noVol } = FLAG

export const ARBITRAGE = belowMinimum | aboveMaximum | order | spread | butterfly | parity
/** Quotes with these are drawn separately and left off the smile line. */
export const DOUBTFUL = ARBITRAGE | crossed | duplicate | wide | noBid

export interface Issue {
  /** Position of the quote it is mainly about. */
  quote: number
  kind: 'arbitrage' | 'quote'
  title: string
  detail: string
  /** It relies on the share price, rate and dividend, not on other quotes alone. */
  needsMarket: boolean
}

export const strikeText = (strike: number) => strike.toLocaleString('en-US', { maximumFractionDigits: 2 })

export const nameOf = (quote: EngineQuote) => `${strikeText(quote.strike)} ${quote.kind}`

/**
 * Every problem in plain English, arbitrage first. A violation involves two or
 * three quotes and any of them could be the wrong one, so it is listed once and
 * names them all.
 */
export function listIssues(quotes: EngineQuote[], checks: QuoteCheck[]): Issue[] {
  const arbitrage: Issue[] = []
  const bad: Issue[] = []
  checks.forEach((check, i) => {
    const quote = quotes[i]!
    const name = nameOf(quote)
    const has = (flag: number) => (check.flags & flag) !== 0
    const isCall = quote.kind === 'call'
    /** The strike that must be worth at least as much: lower for calls, higher for puts. */
    const isBetter = (other: EngineQuote) => (isCall ? other.strike < quote.strike : other.strike > quote.strike)
    const report = (title: string, detail: string, needsMarket = false) =>
      arbitrage.push({ quote: i, kind: 'arbitrage', title, detail, needsMarket })

    if (has(belowMinimum)) {
      report(`${name} is too cheap`, `At ${money(quote.ask)} it costs less than its payoff is already sure to be worth today.`, true)
    }
    if (has(aboveMaximum)) {
      report(`${name} is too dear`, `A buyer offers ${money(quote.bid)}, more than the most it could ever be worth today.`, true)
    }
    if (check.orderWith !== null) {
      const other = quotes[check.orderWith]!
      if (isBetter(other)) {
        report(
          `${name} costs more than the ${nameOf(other)}`,
          `Buy the ${nameOf(other)} at ${money(other.ask)} and sell the ${name} at ${money(quote.bid)}. You are paid to hold the better option, and cannot lose.`,
        )
      }
    }
    if (check.spreadWith !== null) {
      const other = quotes[check.spreadWith]!
      if (isBetter(other)) {
        report(
          `${nameOf(other)} and ${name} are too far apart`,
          `Sell the ${nameOf(other)} at ${money(other.bid)} and buy the ${name} at ${money(quote.ask)}. You are paid more than the ${money(Math.abs(other.strike - quote.strike))} you could ever owe.`,
        )
      }
    }
    if (check.butterflyWith !== null) {
      const [low, high] = check.butterflyWith.map((at) => quotes[at]!) as [EngineQuote, EngineQuote]
      report(
        `${name} bulges above its neighbours`,
        `Selling it at ${money(quote.bid)} pays for a mix of the ${nameOf(low)} and ${nameOf(high)} that always pays at least as much, with cash left over.`,
      )
    }
    if (check.parityWith !== null && isCall) {
      const put = quotes[check.parityWith]!
      report(
        `${name} and ${nameOf(put)} disagree`,
        'Together they copy the share, but at a different price from the share itself. That breaks put-call parity.',
        true,
      )
    }

    const note = (title: string, detail: string) => bad.push({ quote: i, kind: 'quote', title, detail, needsMarket: false })
    if (has(crossed)) note(`${name} is back to front`, `Its bid of ${money(quote.bid)} is above its ask of ${money(quote.ask)}.`)
    if (has(wide)) {
      note(`${name} has a very wide spread`, `Buyers offer ${money(quote.bid)} and sellers want ${money(quote.ask)}, so its real price is anyone’s guess.`)
    }
    if (has(duplicate)) {
      const isFirst = quotes.findIndex((q) => q.kind === quote.kind && q.strike === quote.strike && q.time === quote.time) === i
      if (isFirst) note(`${name} is listed more than once`, 'It is unclear which row to trust, so all of them are left out of the checks between quotes.')
    }
    if (has(noBid)) note(`${name} has no buyers`, 'Its bid is zero, so the middle of the quote is not a real price.')
    if (has(noVol) && !has(ARBITRAGE)) note(`${name} has no implied volatility`, 'Its price has no time value left to measure.')
  })
  return [...arbitrage, ...bad]
}
