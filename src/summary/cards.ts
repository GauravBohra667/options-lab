import type { CrowdPath, HedgePath, PositionSummary } from '../engine/protocol'
import { type Inputs, FREQUENCIES, matchStory } from '../hedge/hedge'
import type { Stats } from '../hedge/stats'
import { madeMoney } from '../hedge/TimeCharts'
import { days, money, number, percent, portion, shortMoney, signedMoney } from '../lib/format'
import { niceTicks } from '../lib/ticks'
import type { Leg, Position } from '../strategy/position'
import type { Card, Figure, Plot } from './card'

const tone = (value: number): Figure['tone'] => (Math.abs(value) < 0.005 ? undefined : value > 0 ? 'gain' : 'lost')

/** Whole dollars without the cents, to keep sentences short. */
const dollars = (value: number) => money(value).replace(/\.00$/, '')

function describeLegs(legs: Leg[]): string {
  const text = legs
    .map(({ side, instrument, quantity, strike }) => {
      const count = quantity.toLocaleString('en-US')
      return instrument === 'stock'
        ? `${side} ${count} ${quantity === 1 ? 'share' : 'shares'}`
        : `${side} ${count} × ${dollars(strike)} ${instrument}`
    })
    .join(', ')
  return text[0]!.toUpperCase() + text.slice(1)
}

/** Scales and grid lines shared by both charts. */
function frame({ ctx, colours, left, top, right, bottom, text }: Plot, xs: [number, number], values: number[]) {
  const [low, high] = [Math.min(0, ...values), Math.max(0, ...values)]
  const room = Math.max(high - low, 0.01) * 0.05
  const x = (value: number) => left + ((value - xs[0]) / (xs[1] - xs[0])) * (right - left)
  const y = (value: number) => bottom - ((value - low + room) / (high - low + 2 * room)) * (bottom - top)
  for (const tick of niceTicks(low - room, high + room, 6)) {
    ctx.fillStyle = tick === 0 ? colours.soft : colours.line
    ctx.fillRect(left, y(tick), right - left, 1)
    text(shortMoney(tick, false), left - 10, y(tick) + 5, 'right')
  }
  return { x, y }
}

function trace(ctx: CanvasRenderingContext2D, points: [number, number][], colour: string, width: number) {
  ctx.strokeStyle = colour
  ctx.lineWidth = width
  ctx.lineJoin = 'round'
  ctx.beginPath()
  for (const [x, y] of points) ctx.lineTo(x, y)
  ctx.stroke()
}

export interface HedgeResult {
  inputs: Inputs
  path: HedgePath
  pathNumber: number
  crowd: CrowdPath[]
  stats: Stats
  /** How many paths `stats` covers. */
  count: number
}

export function describeHedge(inputs: Inputs): string {
  const { side, kind, strike, covered, implied, realised, jumpRate, jumpSize, frequency, cost } = inputs
  const trade = `${side === 'buy' ? 'Buy' : 'Sell'} a ${dollars(strike)} ${kind} on ${covered.toLocaleString('en-US')} ${covered === 1 ? 'share' : 'shares'}, ${days(inputs.days)} to expiry, share at ${dollars(inputs.spot)}.`
  const market = `Implied volatility ${percent(implied, 0)}, realised ${percent(realised, 0)}${jumpRate > 0 ? `, ${number(jumpRate, jumpRate % 1 ? 1 : 0)} ${jumpRate === 1 ? 'jump' : 'jumps'} a year averaging ${percent(jumpSize, 0)}` : ''}.`
  const hedge =
    frequency === 'never'
      ? 'Never hedged.'
      : `Hedged ${FREQUENCIES[frequency].label.toLowerCase()}, trades cost ${percent(cost, 2)}.`
  return `${trade} ${market} ${hedge}`
}

export function hedgeCard({ inputs, path, pathNumber, crowd, stats, count }: HedgeResult): Card {
  const steps = path.profits.length - 1
  const final = path.profits[steps]!
  const winners = crowd.filter(madeMoney).length
  return {
    title: matchStory(inputs)?.name ?? 'Hedging an option',
    detail: describeHedge(inputs),
    figures: [
      { label: `Average of ${count.toLocaleString('en-US')} paths`, value: signedMoney(stats.mean), tone: tone(stats.mean) },
      { label: 'Made money', value: portion(stats.winners) },
      { label: 'One path in 20 did worse than', value: signedMoney(stats.fifthPercentile), tone: tone(stats.fifthPercentile) },
      { label: `Path ${(pathNumber + 1).toLocaleString('en-US')}`, value: signedMoney(final), tone: tone(final) },
    ],
    chartTitle: 'Running profit or loss',
    key: [
      { text: `Path ${(pathNumber + 1).toLocaleString('en-US')}`, colour: 'ink' },
      { text: `${winners} of ${crowd.length} futures made money`, colour: 'profit' },
      { text: `${crowd.length - winners} lost money`, colour: 'loss' },
    ],
    draw(plot) {
      const { ctx, colours, bottom } = plot
      const all = [path.profits, ...crowd.map((other) => other.profits)]
      const { x, y } = frame(plot, [0, 1], [Math.min(...all.flat()), Math.max(...all.flat())])
      ctx.globalAlpha = 0.6
      for (const other of crowd) {
        trace(ctx, other.profits.map((p, i) => [x(other.at[i]!), y(p)]), madeMoney(other) ? colours.profit : colours.loss, 1.2)
      }
      ctx.globalAlpha = 1
      const points = path.profits.map((p, i): [number, number] => [x(i / steps), y(p)])
      trace(ctx, points, colours.page, 7)
      trace(ctx, points, colours.ink, 3)
      for (const day of niceTicks(0, inputs.days, 8).filter(Number.isInteger)) {
        plot.text(day === 0 ? 'Day 0' : String(day), x(day / inputs.days), bottom + 22, 'center')
      }
    },
  }
}

export interface StrategyResult {
  name: string
  position: Position
  summary: PositionSummary
  spots: number[]
  atExpiry: number[]
  /** The other line, and what it shows. */
  inScenario: number[]
  scenarioName: string
}

export function strategyCard({ name, position, summary, spots, atExpiry, inScenario, scenarioName }: StrategyResult): Card {
  const { cost, maxProfit, minProfit, breakEvens } = summary
  return {
    title: name,
    detail: `${describeLegs(position.legs)}. Share at ${dollars(position.spot)}, ${days(position.days)} to expiry, ${position.multiplier.toLocaleString('en-US')} ${position.multiplier === 1 ? 'share' : 'shares'} a contract.`,
    figures: [
      { label: cost < 0 ? 'You receive now' : 'You pay now', value: money(Math.abs(cost)) },
      {
        label: 'Maximum profit',
        value: maxProfit === Infinity ? 'Unlimited' : maxProfit < 0.005 ? 'None' : signedMoney(maxProfit),
        tone: maxProfit < 0.005 ? undefined : 'gain',
      },
      {
        label: 'Maximum loss',
        value: minProfit === -Infinity ? 'Unlimited' : minProfit > -0.005 ? 'None' : signedMoney(minProfit),
        tone: minProfit > -0.005 ? undefined : 'lost',
      },
      { label: 'Break-even', value: breakEvens.length ? breakEvens.map(money).join(', ') : 'None' },
    ],
    chartTitle: 'Profit or loss by share price',
    key: [
      { text: 'At expiry', colour: 'ink' },
      { text: scenarioName, colour: 'accent' },
      { text: 'Share price now', colour: 'soft', dashed: true },
    ],
    draw(plot) {
      const { ctx, colours, left, top, right, bottom } = plot
      const { x, y } = frame(plot, [spots[0]!, spots[spots.length - 1]!], [...atExpiry, ...inScenario])
      const points = atExpiry.map((p, i): [number, number] => [x(spots[i]!), y(p)])
      // Shade between the line and zero, green above and red below.
      const shades = [
        { colour: colours.profit, from: top, to: y(0) },
        { colour: colours.loss, from: y(0), to: bottom },
      ]
      for (const { colour, from, to } of shades) {
        ctx.save()
        ctx.beginPath()
        ctx.rect(left, from, right - left, to - from)
        ctx.clip()
        ctx.globalAlpha = 0.25
        ctx.fillStyle = colour
        ctx.beginPath()
        ctx.moveTo(points[0]![0], y(0))
        for (const [px, py] of points) ctx.lineTo(px, py)
        ctx.lineTo(points[points.length - 1]![0], y(0))
        ctx.fill()
        ctx.restore()
      }
      ctx.strokeStyle = colours.soft
      ctx.lineWidth = 1.5
      ctx.setLineDash([5, 4])
      ctx.beginPath()
      ctx.moveTo(x(position.spot), top)
      ctx.lineTo(x(position.spot), bottom)
      ctx.stroke()
      ctx.setLineDash([])
      trace(ctx, inScenario.map((p, i) => [x(spots[i]!), y(p)]), colours.accent, 2.5)
      trace(ctx, points, colours.ink, 3)
      for (const price of niceTicks(spots[0]!, spots[spots.length - 1]!, 8)) {
        plot.text(dollars(price), x(price), bottom + 22, 'center')
      }
    },
  }
}
