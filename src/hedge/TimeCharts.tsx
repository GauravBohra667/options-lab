import { memo, type PointerEvent, useId, useMemo } from 'react'
import { useWidth } from '../components/useWidth'
import type { CrowdPath, HedgePath } from '../engine/protocol'
import { money, number, shortMoney } from '../lib/format'
import { niceTicks } from '../lib/ticks'
import { STEPS_PER_DAY } from './hedge'

const PAD = { top: 8, right: 14, bottom: 8, left: 58 }

interface Props {
  path: HedgePath
  /** Other futures, drawn behind this one. */
  crowd: CrowdPath[]
  strike: number
  /** Position along the path, in steps. */
  step: number
  onSeek(fraction: number): void
}

export const madeMoney = (path: CrowdPath) => path.profits[path.profits.length - 1]! > 0

/** Price, running profit and hedge, one above the other on the same days. */
export function TimeCharts({ path, crowd, strike, step, onSeek }: Props) {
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

  const jumps = useMemo(
    () => path.jumps.flatMap((count, i) => (count > (path.jumps[i - 1] ?? 0) ? [i / steps] : [])),
    [path, steps],
  )
  const common = { width, x, step, jumps }
  return (
    // The slider above the charts does the same job for keyboards.
    <div ref={frame} className="time-charts" onPointerDown={onPointer} onPointerMove={onPointer}>
      <Track {...common} title="Share price, with the strike as a dashed line" height={165} values={path.spots} crowd={crowd} of="spots" format={shortPrice} line={strike} />
      <Track {...common} title="Running profit or loss" height={190} values={path.profits} crowd={crowd} of="profits" format={(v) => shortMoney(v, false)} zero />
      <Track {...common} title="Shares held as the hedge" height={76} values={path.shares} format={shortShares} stepped zero />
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

const NOBODY: CrowdPath[] = []
const shortPrice = (value: number) => money(value).replace(/\.00$/, '')
const shortShares = (value: number) => number(value, Math.abs(value) < 10 && value !== 0 ? 1 : 0)

interface TrackProps {
  title: string
  width: number
  height: number
  values: number[]
  step: number
  x: number
  /** Where the share jumped, as fractions of the path. */
  jumps: number[]
  format(value: number): string
  /** A dashed reference line. */
  line?: number
  /** Hold each value until the next, as a hedge does. */
  stepped?: boolean
  zero?: boolean
  crowd?: CrowdPath[]
  /** Which of the crowd's values to draw. */
  of?: 'spots' | 'profits'
}

function Track({ title, width, height, values, step, x, jumps, format, line, stepped = false, zero = false, crowd = NOBODY, of = 'spots' }: TrackProps) {
  const clip = useId()
  const now = values[Math.round(step)]!
  const { min, max } = useMemo(() => {
    const all = [...values, ...(line === undefined ? [] : [line]), ...(zero ? [0] : [])]
    for (const other of crowd) all.push(...other[of])
    const [low, high] = [Math.min(...all), Math.max(...all)]
    const room = Math.max(high - low, Math.abs(high) * 1e-4, 1e-6) * 0.08
    return { min: low - room, max: high + room }
  }, [values, line, zero, crowd, of])
  const y = (value: number) => height - PAD.bottom - ((value - min) / (max - min)) * (height - PAD.top - PAD.bottom)

  return (
    <div className="track">
      <div className="track-title">{title}</div>
      <div className="track-plot">
        {crowd.length > 0 && <Crowd {...{ crowd, of, width, height, min, max }} />}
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
          {jumps.map((at) => (
            <line key={at} className="jump" x1={PAD.left + at * (width - PAD.left - PAD.right)} x2={PAD.left + at * (width - PAD.left - PAD.right)} y1={0} y2={height} />
          ))}
          <Drawing {...{ values, width, height, min, max, stepped, tone: crowd.length > 0 ? 'ink' : 'quiet' }} />
        </g>
        <line className="cross" x1={x} x2={x} y1={0} y2={height} />
        <circle className={`dot dot-${crowd.length > 0 ? 'ink' : 'quiet'}`} cx={x} cy={y(now)} r={crowd.length > 0 ? 6 : 5} />
      </svg>
      </div>
    </div>
  )
}

interface Frame {
  width: number
  height: number
  min: number
  max: number
}

/** Pixel positions for a fraction along the path, and for a value. */
const scales = ({ width, height, min, max }: Frame) => ({
  x: (at: number) => (PAD.left + at * (width - PAD.left - PAD.right)).toFixed(1),
  y: (value: number) =>
    (height - PAD.bottom - ((value - min) / (max - min)) * (height - PAD.top - PAD.bottom)).toFixed(1),
})

/**
 * Other futures, coloured by whether each one ended in profit. It has a layer
 * of its own, so playing the path in front never redraws it.
 */
const Crowd = memo(function Crowd({ crowd, of, ...frame }: Frame & { crowd: CrowdPath[]; of: 'spots' | 'profits' }) {
  const { x, y } = scales(frame)
  return (
    <svg className="crowd" width={frame.width} height={frame.height} aria-hidden="true">
      {crowd.map((other, i) => (
        <path
          key={i}
          className={madeMoney(other) ? 'crowd-up' : 'crowd-down'}
          d={other[of].map((value, j) => `${j ? 'L' : 'M'}${x(other.at[j]!)},${y(value)}`).join('')}
        />
      ))}
    </svg>
  )
})

/** The whole line. It never changes while playing: only the window over it moves. */
const Drawing = memo(function Drawing({
  values,
  stepped,
  tone,
  ...frame
}: Frame & { values: number[]; stepped: boolean; tone: 'ink' | 'quiet' }) {
  const { x, y } = scales(frame)
  const last = values.length - 1
  const path = values
    .map((v, i) => (i === 0 ? `M${x(0)},${y(v)}` : stepped ? `H${x(i / last)}V${y(v)}` : `L${x(i / last)},${y(v)}`))
    .join('')
  return (
    <>
      {tone === 'ink' && <path className="line line-halo" d={path} />}
      <path className={`line line-${tone}`} d={path} />
    </>
  )
})
