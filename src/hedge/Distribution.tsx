import { type KeyboardEvent, type PointerEvent, useMemo, useState } from 'react'
import { useWidth } from '../components/useWidth'
import { percent, shortMoney, signedMoney } from '../lib/format'
import { niceTicks } from '../lib/ticks'
import { type Bar, histogram } from './stats'

const HEIGHT = 240
const PAD = { top: 44, right: 12, bottom: 30, left: 12 }

interface Props {
  profits: number[]
  mean: number
  /** Final profit of the path being shown above. */
  current: number
}

/** How often each result came up. Green bars made money and red bars lost it. */
export function Distribution({ profits, mean, current }: Props) {
  const [frame, width] = useWidth<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)
  const bars = useMemo(() => histogram(profits, width < 460 ? 24 : 44), [profits, width])

  const low = bars[0]!.from
  const high = bars[bars.length - 1]!.to
  const tallest = Math.max(...bars.map((bar) => bar.count))
  const x = (value: number) => PAD.left + ((value - low) / (high - low)) * (width - PAD.left - PAD.right)
  const y = (count: number) => HEIGHT - PAD.bottom - (count / tallest) * (HEIGHT - PAD.top - PAD.bottom)
  const inside = (value: number) => Math.min(high, Math.max(low, value))
  const barAt = (value: number) => {
    const found = bars.findIndex((bar) => value < bar.to)
    return found === -1 ? bars.length - 1 : found
  }
  const index = Math.min(active ?? barAt(mean), bars.length - 1)
  const describe = (bar: Bar, i: number) => {
    const range =
      i === 0
        ? `Below ${signedMoney(bar.to)}`
        : i === bars.length - 1
          ? `Above ${signedMoney(bar.from)}`
          : `${signedMoney(bar.from)} to ${signedMoney(bar.to)}`
    return `${range}: ${bar.count.toLocaleString('en-US')} paths, ${percent((bar.count / profits.length) * 100)}`
  }

  function onPointer(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const fraction = (event.clientX - box.left - PAD.left) / (width - PAD.left - PAD.right)
    setActive(Math.min(bars.length - 1, Math.max(0, Math.floor(fraction * bars.length))))
  }

  function onKey(event: KeyboardEvent) {
    const move = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 5, PageDown: -5 }[event.key]
    const next = move ? index + move : event.key === 'Home' ? 0 : event.key === 'End' ? bars.length - 1 : null
    if (next === null) return
    event.preventDefault()
    setActive(Math.min(bars.length - 1, Math.max(0, next)))
  }

  const markers = [
    { name: 'Average', at: x(inside(mean)), top: 14, tone: 'marker' },
    { name: 'This path', at: x(inside(current)), top: 30, tone: 'marker marker-accent' },
  ]
  return (
    <figure className="chart">
      <div
        ref={frame}
        className="chart-frame"
        role="slider"
        tabIndex={0}
        aria-label="How often each result came up. Use the arrow keys to read the bars."
        aria-valuemin={0}
        aria-valuemax={bars.length - 1}
        aria-valuenow={index}
        aria-valuetext={describe(bars[index]!, index)}
        onPointerMove={onPointer}
        onPointerDown={onPointer}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={onKey}
      >
        <svg width={width} height={HEIGHT} aria-hidden="true">
          {bars.map((bar, i) => (
            <rect
              key={bar.from}
              className={`${bar.from < 0 ? 'bar-down' : 'bar-up'}${active !== null && active !== i ? ' bar-faded' : ''}`}
              x={x(bar.from) + 1}
              y={y(bar.count)}
              width={Math.max(1, x(bar.to) - x(bar.from) - 2)}
              height={HEIGHT - PAD.bottom - y(bar.count)}
            />
          ))}
          <line className="zero" x1={PAD.left} x2={width - PAD.right} y1={HEIGHT - PAD.bottom} y2={HEIGHT - PAD.bottom} />
          {low < 0 && high > 0 && (
            <line className="zero" x1={x(0)} x2={x(0)} y1={PAD.top} y2={HEIGHT - PAD.bottom + 5} />
          )}
          {niceTicks(low, high, width < 460 ? 4 : 8).map((tick) => (
            <text key={tick} className="tick" x={x(tick)} y={HEIGHT - 9} textAnchor={edge(x(tick), width)}>
              {shortMoney(tick)}
            </text>
          ))}
          {markers.map((marker) => {
            // Point the label away from the other line when they are close.
            const crowded = markers.some((other) => other.at > marker.at && other.at - marker.at < 80)
            const flip = marker.at > width - 90 || (crowded && marker.at > 90)
            return (
              <g key={marker.name}>
                <line className={marker.tone} x1={marker.at} x2={marker.at} y1={marker.top - 9} y2={HEIGHT - PAD.bottom} />
                <text className="tick" x={marker.at + (flip ? -6 : 6)} y={marker.top} textAnchor={flip ? 'end' : 'start'}>
                  {marker.name}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
      <figcaption className="hint" data-testid="bar">
        {active === null
          ? 'Green bars made money and red bars lost it. The end bars include anything more extreme.'
          : describe(bars[index]!, index)}
      </figcaption>
    </figure>
  )
}

const edge = (at: number, width: number) => (at < 30 ? 'start' : at > width - 30 ? 'end' : 'middle')
