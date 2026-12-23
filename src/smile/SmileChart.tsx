import { type KeyboardEvent, type PointerEvent, useState } from 'react'
import { useWidth } from '../components/useWidth'
import { percent } from '../lib/format'
import { niceTicks } from '../lib/ticks'
import type { Point } from './shape'

const HEIGHT = 300
const PAD = { top: 26, right: 16, bottom: 34, left: 52 }

interface Props {
  points: Point[]
  spot: number
  middle: number | null
  nameOf(point: Point): string
  formatStrike(strike: number): string
}

/** Implied volatility by strike, with the range from bid to ask. */
export function SmileChart({ points, spot, middle, nameOf, formatStrike }: Props) {
  const [frame, width] = useWidth<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)

  const trusted = points.filter((p) => p.trusted)
  // Doubtful points can be wild. They must not squash the rest of the picture.
  const scale = (trusted.length ? trusted : points).flatMap((p) => [p.vol, p.low ?? p.vol, p.high ?? p.vol])
  const [bottom, top] = [Math.min(...scale), Math.max(...scale)]
  const span = Math.max(top - bottom, 2)
  const near = points.filter((p) => p.vol > bottom - span && p.vol < top + span)
  const hidden = points.length - near.length
  const low = Math.max(0, Math.min(bottom, ...near.map((p) => p.vol)) - span * 0.12)
  const high = Math.max(top, ...near.map((p) => p.vol)) + span * 0.12

  const strikes = [...near.map((p) => p.strike), spot]
  const [left, right] = [Math.min(...strikes), Math.max(...strikes)]
  const edge = Math.max((right - left) * 0.04, spot * 0.001)
  const x = (strike: number) => PAD.left + ((strike - left + edge) / (right - left + 2 * edge)) * (width - PAD.left - PAD.right)
  const y = (vol: number) => HEIGHT - PAD.bottom - ((vol - low) / (high - low)) * (HEIGHT - PAD.top - PAD.bottom)

  const index = Math.min(active ?? 0, near.length - 1)
  const read = (p: Point) =>
    `${nameOf(p)}: ${percent(p.vol)}${p.low !== null && p.high !== null && p.high > p.low ? `, from ${percent(p.low)} at the bid to ${percent(p.high)} at the ask` : ''}${p.trusted ? '' : '. Doubtful quote'}`

  function onPointer(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const at = event.clientX - box.left
    setActive(near.reduce((best, p, i) => (Math.abs(x(p.strike) - at) < Math.abs(x(near[best]!.strike) - at) ? i : best), 0))
  }
  function onKey(event: KeyboardEvent) {
    const move = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key]
    const next = move ? (active === null ? 0 : index + move) : event.key === 'Home' ? 0 : event.key === 'End' ? near.length - 1 : null
    if (next === null) return
    event.preventDefault()
    setActive(Math.min(near.length - 1, Math.max(0, next)))
  }

  const spotLeft = x(spot) > width - 90
  return (
    <figure className="chart">
      <ul className="legend">
        <li>
          <span className="key key-accent" aria-hidden="true" />
          Implied volatility, with its bid to ask range
        </li>
        {near.length > trusted.length && (
          <li>
            <span className="key-cross" aria-hidden="true">
              ×
            </span>
            Doubtful quote, left off the line
          </li>
        )}
        {middle !== null && (
          <li>
            <span className="key key-dashed" aria-hidden="true" />
            Flat line the basic model assumes
          </li>
        )}
      </ul>
      <div
        ref={frame}
        className="chart-frame"
        role="slider"
        tabIndex={0}
        aria-label="Implied volatility by strike. Use the arrow keys to read values."
        aria-valuemin={0}
        aria-valuemax={near.length - 1}
        aria-valuenow={index}
        aria-valuetext={read(near[index]!)}
        onPointerMove={onPointer}
        onPointerDown={onPointer}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={onKey}
      >
        <svg width={width} height={HEIGHT} aria-hidden="true">
          {niceTicks(low, high, 5).map((tick) => (
            <g key={tick}>
              <line className="grid" x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} />
              <text className="tick" x={PAD.left - 8} y={y(tick) + 4} textAnchor="end">
                {percent(tick, Number.isInteger(tick) ? 0 : 1)}
              </text>
            </g>
          ))}
          {niceTicks(left, right, width < 460 ? 4 : 8).map((tick) => (
            <text key={tick} className="tick" x={x(tick)} y={HEIGHT - 12} textAnchor="middle">
              {formatStrike(tick)}
            </text>
          ))}
          <line className="marker spot" x1={x(spot)} x2={x(spot)} y1={PAD.top - 6} y2={HEIGHT - PAD.bottom} />
          <text className="tick" x={x(spot) + (spotLeft ? -6 : 6)} y={PAD.top} textAnchor={spotLeft ? 'end' : 'start'}>
            Share price
          </text>
          {middle !== null && <line className="marker" x1={PAD.left} x2={width - PAD.right} y1={y(middle)} y2={y(middle)} />}
          {active !== null && <line className="cross" x1={x(near[index]!.strike)} x2={x(near[index]!.strike)} y1={PAD.top} y2={HEIGHT - PAD.bottom} />}
          <path className="line line-accent" d={trusted.map((p, i) => `${i ? 'L' : 'M'}${x(p.strike).toFixed(1)},${y(p.vol).toFixed(1)}`).join('')} />
          {trusted.map(
            (p) =>
              p.low !== null &&
              p.high !== null && (
                <line key={p.quote} className="range" x1={x(p.strike)} x2={x(p.strike)} y1={y(p.low)} y2={y(p.high)} />
              ),
          )}
          {near.map((p) => {
            const [cx, cy] = [x(p.strike), y(p.vol)]
            return p.trusted ? (
              <circle key={p.quote} className="dot dot-accent" cx={cx} cy={cy} r={5} />
            ) : (
              <path key={p.quote} className="doubtful" d={`M${cx - 5},${cy - 5}l10,10m0,-10l-10,10`} />
            )
          })}
        </svg>
      </div>
      <figcaption className="hint" data-testid="smile-readout">
        {active !== null
          ? read(near[index]!)
          : hidden > 0
            ? `${hidden} doubtful ${hidden === 1 ? 'quote is' : 'quotes are'} too far away to show.`
            : 'Point at the chart to read each option.'}
      </figcaption>
    </figure>
  )
}
