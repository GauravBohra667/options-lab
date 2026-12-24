import { type KeyboardEvent, type PointerEvent, useEffect, useId, useRef, useState } from 'react'
import { niceTicks } from '../lib/ticks'

export interface Series {
  name: string
  values: number[]
  tone: 'accent' | 'quiet'
}

interface Props {
  label: string
  xName: string
  x: number[]
  series: Series[]
  /** Vertical reference lines, such as the current share price. */
  markers: { name: string; x: number }[]
  formatX(value: number): string
  formatY(value: number): string
  /** Shorter values for the axis. Defaults to `formatY`. */
  formatTick?(value: number): string
  /** Points to mark on the zero line, such as break-evens. */
  zeros?: { name: string; at: number[] }
  /** Shade this series against zero and name the two sides. */
  shade?: { series: number; above: string; below: string }
  /** Where the readout starts before anyone touches the chart. */
  start: number
}

const HEIGHT = 330
const PAD = { top: 26, right: 14, bottom: 34, left: 58 }

/** A line chart with a pointer and keyboard readout, plus a table view. */
export function LineChart({ label, xName, x, series, markers, formatX, formatY, formatTick = formatY, zeros, shade, start }: Props) {
  const clipId = useId()
  const frame = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(640)
  const [active, setActive] = useState<number | null>(null)

  useEffect(() => {
    const element = frame.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => entry && setWidth(Math.max(240, entry.contentRect.width)))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const xMin = x[0] ?? 0
  const xMax = x[x.length - 1] ?? 1
  const all = series.flatMap((s) => s.values)
  const highest = Math.max(...all, 0)
  const lowest = Math.min(...all, 0)
  const room = Math.max(highest - lowest, 0.01) * 0.06
  const yMin = lowest < 0 ? lowest - room : 0
  const yMax = highest + room
  const yTicks = niceTicks(yMin, yMax, 5)
  const xTicks = niceTicks(xMin, xMax, width < 460 ? 4 : 7)
  const toX = (value: number) => PAD.left + ((value - xMin) / (xMax - xMin)) * (width - PAD.left - PAD.right)
  const toY = (value: number) => HEIGHT - PAD.bottom - ((value - yMin) / (yMax - yMin)) * (HEIGHT - PAD.top - PAD.bottom)
  const path = (values: number[]) =>
    values.map((v, i) => `${i ? 'L' : 'M'}${toX(x[i]!).toFixed(1)},${toY(v).toFixed(1)}`).join('')

  const nearest = (value: number) =>
    x.reduce((best, candidate, i) => (Math.abs(candidate - value) < Math.abs(x[best]! - value) ? i : best), 0)
  const index = active ?? nearest(start)
  const read = (i: number) =>
    `${xName} ${formatX(x[i]!)}: ${series.map((s) => `${s.name} ${formatY(s.values[i]!)}`).join(', ')}`

  function onPointer(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const fraction = (event.clientX - box.left - PAD.left) / (box.width - PAD.left - PAD.right)
    setActive(nearest(xMin + fraction * (xMax - xMin)))
  }

  function onKey(event: KeyboardEvent) {
    const move = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[event.key]
    let next: number
    if (move) next = index + move
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = x.length - 1
    else return
    event.preventDefault()
    setActive(Math.min(x.length - 1, Math.max(0, next)))
  }

  const tipOnLeft = toX(x[index]!) > width / 2

  return (
    <figure className="chart">
      <ul className="legend">
        {series.map((s) => (
          <li key={s.name}>
            <span className={`key key-${s.tone}`} aria-hidden="true" />
            {s.name}
          </li>
        ))}
        {zeros && zeros.at.length > 0 && (
          <li>
            <span className="key-dot" aria-hidden="true" />
            {zeros.name}
          </li>
        )}
      </ul>
      <div
        ref={frame}
        className="chart-frame"
        role="slider"
        tabIndex={0}
        aria-label={`${label}. Use the arrow keys to read values.`}
        aria-valuemin={xMin}
        aria-valuemax={xMax}
        aria-valuenow={x[index]}
        aria-valuetext={read(index)}
        onPointerMove={onPointer}
        onPointerDown={onPointer}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={onKey}
      >
        <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} aria-hidden="true">
          {shade && series[shade.series] && (
            <>
              <clipPath id={`${clipId}-above`}>
                <rect x={PAD.left} y={0} width={width} height={toY(0)} />
              </clipPath>
              <clipPath id={`${clipId}-below`}>
                <rect x={PAD.left} y={toY(0)} width={width} height={HEIGHT} />
              </clipPath>
              {(['above', 'below'] as const).map((side) => (
                <path
                  key={side}
                  className={`shade-${side}`}
                  clipPath={`url(#${clipId}-${side})`}
                  d={`${path(series[shade.series]!.values)}L${toX(xMax)},${toY(0)}L${toX(xMin)},${toY(0)}Z`}
                />
              ))}
              <text className="tick" x={PAD.left + 6} y={toY(0) - 7}>
                {shade.above}
              </text>
              {lowest < 0 && (
                <text className="tick" x={PAD.left + 6} y={toY(0) + 16}>
                  {shade.below}
                </text>
              )}
            </>
          )}
          {yTicks.map((tick) => (
            <g key={tick}>
              <line className={tick === 0 ? 'zero' : 'grid'} x1={PAD.left} x2={width - PAD.right} y1={toY(tick)} y2={toY(tick)} />
              <text className="tick" x={PAD.left - 8} y={toY(tick) + 4} textAnchor="end">
                {formatTick(tick).replace(/\.00$/, '')}
              </text>
            </g>
          ))}
          {xTicks.map((tick) => (
            <text key={tick} className="tick" x={toX(tick)} y={HEIGHT - 12} textAnchor="middle">
              {formatX(tick).replace(/\.00$/, '')}
            </text>
          ))}
          {markers
            .filter((m) => m.x >= xMin && m.x <= xMax)
            .sort((a, b) => a.x - b.x)
            .map((m, i, all) => {
              // The leftmost label sits left of its line and the rest sit right,
              // so no label crosses another line. Edges win over that rule.
              const roomLeft = toX(m.x) > PAD.left + 80
              const roomRight = toX(m.x) < width - PAD.right - 80
              const right = all.length > 1 && i === 0 ? !roomLeft : roomRight
              return (
                <g key={m.name}>
                  <line className="marker" x1={toX(m.x)} x2={toX(m.x)} y1={PAD.top - 4} y2={HEIGHT - PAD.bottom} />
                  <text
                    className="tick"
                    x={toX(m.x) + (right ? 5 : -5)}
                    y={PAD.top + 4 + (roomLeft && roomRight ? 0 : i * 15)}
                    textAnchor={right ? 'start' : 'end'}
                  >
                    {m.name}
                  </text>
                </g>
              )
            })}
          {!shade &&
            series
              .filter((s) => s.tone === 'accent')
              .map((s) => (
                <path
                  key={s.name}
                  className="area"
                  d={`${path(s.values)}L${toX(xMax).toFixed(1)},${toY(0).toFixed(1)}L${toX(xMin).toFixed(1)},${toY(0).toFixed(1)}Z`}
                />
              ))}
          {series.map((s) => (
            <path key={s.name} className={`line line-${s.tone}`} d={path(s.values)} />
          ))}
          {zeros?.at
            .filter((at) => at >= xMin && at <= xMax)
            .map((at) => (
              <circle key={at} className="zero-dot" cx={toX(at)} cy={toY(0)} r={5} />
            ))}
          {active !== null && (
            <line className="cross" x1={toX(x[index]!)} x2={toX(x[index]!)} y1={PAD.top} y2={HEIGHT - PAD.bottom} />
          )}
          {series.map((s) => (
            <circle key={s.name} className={`dot dot-${s.tone}`} cx={toX(x[index]!)} cy={toY(s.values[index]!)} r={5} />
          ))}
        </svg>
        {active !== null && (
          <div
            className="readout"
            style={tipOnLeft ? { right: width - toX(x[index]!) + 12 } : { left: toX(x[index]!) + 12 }}
          >
            <div className="readout-x">
              {xName} {formatX(x[index]!)}
            </div>
            {series.map((s) => (
              <div key={s.name} className="readout-row">
                <span className={`key key-${s.tone}`} />
                <strong>{formatY(s.values[index]!)}</strong> {s.name.toLowerCase()}
              </div>
            ))}
          </div>
        )}
      </div>
      <details className="table-view">
        <summary>View as a table</summary>
        <div className="table-scroll" tabIndex={0} role="region" aria-label={`${label}, as a table`}>
          <table>
            <thead>
              <tr>
                <th scope="col">{xName}</th>
                {series.map((s) => (
                  <th key={s.name} scope="col">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {x.map((value, i) =>
                i % 5 === 0 ? (
                  <tr key={value}>
                    <th scope="row">{formatX(value)}</th>
                    {series.map((s) => (
                      <td key={s.name}>{formatY(s.values[i]!)}</td>
                    ))}
                  </tr>
                ) : null,
              )}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  )
}
