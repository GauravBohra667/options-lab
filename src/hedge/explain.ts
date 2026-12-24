import type { ProfitParts } from '../engine/protocol'
import { money, percent, signedMoney } from '../lib/format'
import type { Inputs } from './hedge'

interface Result {
  profit: number
  parts: ProfitParts
  /** The volatility the path showed, as a decimal. */
  realised: number
  trades: number
  jumps: number
}

/** Why one path made or lost money, in plain English, from its actual numbers. */
export function explain(inputs: Inputs, { profit, parts, realised, trades, jumps }: Result) {
  const bought = inputs.side === 'buy'
  const direction = parts.optionDelta + parts.hedgeDelta
  const time = parts.theta + parts.interest + parts.dividends
  const swings = parts.gamma + time
  const level = Math.abs(profit) < 0.005

  // The main reason is whichever part pushed hardest the way things ended up.
  const pushes = { swings, direction, jump: parts.jump, costs: parts.costs, remainder: parts.remainder }
  const sign = profit < 0 ? -1 : 1
  const cause = (Object.keys(pushes) as (keyof typeof pushes)[]).reduce((a, b) =>
    pushes[b] * sign > pushes[a] * sign ? b : a,
  )

  const reasons: Record<keyof typeof pushes, string> = {
    swings: swingsReason(bought, swings > 0, time),
    direction:
      inputs.frequency === 'never'
        ? `the share went ${profit > 0 ? 'your way' : 'against you'} and there was no hedge to cancel it`
        : `the share happened to move ${profit > 0 ? 'your way' : 'against you'} between hedges`,
    jump: `the share jumped ${times(jumps)}, faster than any hedge could follow`,
    costs: 'trading costs were bigger than everything else put together',
    remainder: 'of moves too large for the Greeks to describe',
  }
  const headline = level
    ? 'This path ended level.'
    : `You ${profit > 0 ? 'made' : 'lost'} money mainly because ${reasons[cause]}.`

  const details: string[] = []
  const shown = realised * 100
  const verb = bought ? 'paid for' : 'were paid for'
  const gap = shown - inputs.implied
  const size = Math.abs(gap) < 1 ? 'about the same' : gap > 0 ? 'more' : 'less'
  let volatility = `You ${verb} ${percent(inputs.implied, 0)} volatility and the share showed ${percent(shown, 0)} on this path${jumps ? ', jumps included' : ''}, ${size}${size === 'about the same' ? '' : ' than the price allowed for'}.`
  const helped = bought ? gap > 0 : gap < 0
  const moves = swings + parts.jump
  if (size !== 'about the same' && Math.abs(moves) >= 0.005 && helped !== moves > 0) {
    volatility += ' That did not carry through, because what counts is moving while the share is near the strike.'
  }
  details.push(volatility)
  if (jumps > 0) {
    details.push(
      `The share jumped ${times(jumps)}. ${jumps === 1 ? 'That' : 'Together those'} came to ${signedMoney(parts.jump)}, because ${inputs.frequency === 'never' ? 'there was no hedge' : 'the hedge was set for the price before the jump'}.`,
    )
  }
  details.push(
    `Swings in the share (gamma) came to ${signedMoney(parts.gamma)}, while time, interest${inputs.dividend ? ' and dividends' : ''} came to ${signedMoney(time)}. Together: ${signedMoney(swings)}.`,
  )
  if (inputs.frequency === 'never') {
    details.push(`The share’s direction came to ${signedMoney(direction)}, because nothing was hedged.`)
  } else if (Math.abs(direction) < 0.005) {
    details.push(`Hedging at every step cancelled the share’s direction completely${jumps ? ', outside the jumps' : ''}.`)
  } else {
    details.push(`Direction the hedge missed between trades came to ${signedMoney(direction)}. That part is luck, and averages out over many paths.`)
  }
  if (trades > 0 && inputs.cost > 0) {
    details.push(`${trades.toLocaleString('en-US')} share trades cost ${money(-parts.costs)}.`)
  }
  return { headline, details }
}

const times = (count: number) => (count === 1 ? 'once' : count === 2 ? 'twice' : `${count} times`)

function swingsReason(bought: boolean, good: boolean, time: number): string {
  // Usually time costs a buyer and pays a seller. Interest can reverse that.
  const usual = bought ? time <= 0 : time >= 0
  if (!usual) return `both the share’s swings and the passing of time ${good ? 'helped' : 'counted against'} you`
  if (bought) {
    return good
      ? 'the share’s swings earned more than the passing of time cost'
      : 'the passing of time cost more than the share’s swings earned'
  }
  return good
    ? 'the passing of time paid you more than the share’s swings cost'
    : 'the share’s swings cost more than the passing of time paid you'
}
