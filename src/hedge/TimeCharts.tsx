import { memo, type PointerEvent, useId, useMemo } from 'react'
import { useWidth } from '../components/useWidth'
import type { HedgePath } from '../engine/protocol'
import { money, number, shortMoney } from '../lib/format'
import { niceTicks } from '../lib/ticks'
import { STEPS_PER_DAY } from './hedge'

const PAD = { top: 8, right: 14, bottom: 8, left: 58 }

interface Props {
  path: HedgePath
  strike: number
  /** Position along the path, in steps. */
  step: number
  onSeek(fraction: number): void
}

/** Price, hedge and running profit, one above the other on the same days. */
export function TimeCharts({ path, strike, step, onSeek }: Props) {
  const [frame, width] = useWidth<HTMLDivElement>()
  const steps = path.spots.length - 1
  const days = steps / STEPS_PER_DAY
  const inner = width - PAD.left - PAD.right
  const x = PAD.left + (step / steps) * inner

  function onPointer(event: PointerEvent<HTMLDivElement>) {
    if (event.type === 'pointermove' && event.buttons === 0) return
    const box = event.currentTarget.getBoundingClientRect()
    onSeek((event.clientX - box.left - PAD.left) / inner)
  }

  const common = { width, x, step }
  return (
    // The slider above the charts does the same job for keyboards.
    <div ref={frame} className="time-charts" onPointerDown={onPointer} onPointerMove={onPointer}>
      <Track {...common} title="Share price, with the strike as a dashed line" height={130} values={path.spots} format={shortPrice} line={strike} />
      <Track {...common} title="Shares held as the hedge" height={100} values={path.shares} format={shortShares} stepped zero />
      <Track {...common} title="Running profit or loss" height={140} values={path.profits} format={(v) => shortMoney(v, false)} zero shaded accent />
      <svg width={width} height={20} aria-hidden="true">
        {niceTicks(0, days, width < 460 ? 4 : 8)
          .filter((day) => Number.isInteger(day))
          .map((day) => (
            <text key={day} className="tick" x={PAD.left + (day / days) * inner} y={14} textAnchor="middle">
              {day === 0 ? 'Day 0' : day}
            </text>
          ))}
      </svg>
    </div>
  )
}

const shortPrice = (value: number) => money(value).replace(/\.00$/, '')
const shortShares = (value: number) => number(value, Math.abs(value) < 10 && value !== 0 ? 1 : 0)

interface TrackProps {
  title: string
  width: number
  height: number
  values: number[]
  step: number
  x: number
  format(value: number): string
  /** A dashed reference line. */
  line?: number
  /** Hold each value until the next, as a hedge does. */
  stepped?: boolean
  zero?: boolean
  shaded?: boolean
  accent?: boolean
}

function Track({ title, width, height, values, step, x, format, line, stepped = false, zero = false, shaded = false, accent = false }: TrackProps) {
  const clip = useId()
  const now = values[Math.round(step)]!
  const { min, max } = useMemo(() => {
    const all = [...values, ...(line === undefined ? [] : [line]), ...(zero ? [0] : [])]
    const [low, high] = [Math.min(...all), Math.max(...all)]
    const room = Math.max(high - low, Math.abs(high) * 1e-4, 1e-6) * 0.08
    return { min: low - room, max: high + room }
  }, [values, line, zero])
  const y = (value: number) => height - PAD.bottom - ((value - min) / (max - min)) * (height - PAD.top - PAD.bottom)

  return (
    <div className="track">
      <div className="track-title">{title}</div>
      <svg width={width} height={height} aria-hidden="true">
        {niceTicks(min, max, height < 120 ? 2 : 3).map((tick) => (
          <g key={tick}>
            <line className={zero && tick === 0 ? 'zero' : 'grid'} x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} />
            <text className="tick" x={PAD.left - 8} y={y(tick) + 4} textAnchor="end">
              {format(tick)}
            </text>
          </g>
        ))}
        {line !== undefined && (
          <line className="marker" x1={PAD.left} x2={width - PAD.right} y1={y(line)} y2={y(line)} />
        )}
        <clipPath id={`${clip}-seen`}>
          <rect x={0} y={0} width={Math.max(0, x)} height={height} />
        </clipPath>
        <g clipPath={`url(#${clip}-seen)`}>
          <Drawing {...{ values, width, height, min, max, stepped, shaded, accent, clip }} />
        </g>
        <line className="cross" x1={x} x2={x} y1={0} y2={height} />
        <circle className={`dot dot-${accent ? 'accent' : 'quiet'}`} cx={x} cy={y(now)} r={5} />
      </svg>
    </div>
  )
}

interface DrawingProps {
  values: number[]
  width: number
  height: number
  min: number
  max: number
  stepped: boolean
  shaded: boolean
  accent: boolean
  clip: string
}

/** The whole line. It never changes while playing: only the window over it moves. */
const Drawing = memo(function Drawing({ values, width, height, min, max, stepped, shaded, accent, clip }: DrawingProps) {
  const last = values.length - 1
  const x = (i: number) => (PAD.left + (i / last) * (width - PAD.left - PAD.right)).toFixed(1)
  const y = (value: number) =>
    (height - PAD.bottom - ((value - min) / (max - min)) * (height - PAD.top - PAD.bottom)).toFixed(1)
  const path = values
    .map((v, i) => (i === 0 ? `M${x(0)},${y(v)}` : stepped ? `H${x(i)}V${y(v)}` : `L${x(i)},${y(v)}`))
    .join('')
  const zero = Number(y(0))
  return (
    <>
      {shaded && (
        <>
          <clipPath id={`${clip}-above`}>
            <rect x={0} y={0} width={width} height={Math.max(0, zero)} />
          </clipPath>
          <clipPath id={`${clip}-below`}>
            <rect x={0} y={zero} width={width} height={height} />
          </clipPath>
          {(['above', 'below'] as const).map((side) => (
            <path key={side} className={`shade-${side}`} clipPath={`url(#${clip}-${side})`} d={`${path}L${x(last)},${zero}L${x(0)},${zero}Z`} />
          ))}
        </>
      )}
      <path className={`line line-${accent ? 'accent' : 'quiet'}`} d={path} />
    </>
  )
})
