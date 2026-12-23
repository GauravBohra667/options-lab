import { type KeyboardEvent, type PointerEvent, useId, useState } from 'react'
import { useWidth } from '../components/useWidth'
import type { Estimate } from '../engine/protocol'
import { money } from '../lib/format'
import { niceTicks } from '../lib/ticks'

const HEIGHT = 270
const PAD = { top: 12, right: 14, bottom: 34, left: 58 }

interface Props {
  paths: number[]
  exact: number
  plain: Estimate[]
  /** A second method to compare with plain. */
  chosen: { name: string; steps: Estimate[] } | null
}

/** The estimate and its 95% range as paths are added, on a log scale. */
export function ConvergenceChart({ paths, exact, plain, chosen }: Props) {
  const [frame, width] = useWidth<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)
  const clip = useId()

  const first = Math.log10(paths[0]!)
  const last = Math.log10(paths[paths.length - 1]!)
  const inner = width - PAD.left - PAD.right
  const x = (count: number) => PAD.left + ((Math.log10(count) - first) / (last - first)) * inner
  // Centred on the exact price, and tall enough for the first plain range.
  const reach = Math.max(...plain.map((e) => Math.abs(e.price - exact) + 1.96 * e.standardError), exact * 1e-3, 1e-6)
  const y = (value: number) => PAD.top + ((exact + reach - value) / (2 * reach)) * (HEIGHT - PAD.top - PAD.bottom)

  const line = (steps: Estimate[]) =>
    steps.map((e, i) => `${i ? 'L' : 'M'}${x(paths[i]!).toFixed(1)},${y(e.price).toFixed(1)}`).join('')
  const band = (steps: Estimate[]) => {
    const edge = (side: number) => steps.map((e, i) => `${x(paths[i]!).toFixed(1)},${y(e.price + side * 1.96 * e.standardError).toFixed(1)}`)
    return `M${edge(1).join('L')}L${edge(-1).reverse().join('L')}Z`
  }

  const series = [
    { name: 'Plain', steps: plain, tone: chosen ? 'quiet' : 'accent' },
    ...(chosen ? [{ name: chosen.name, steps: chosen.steps, tone: 'accent' }] : []),
  ]
  const index = Math.min(active ?? paths.length - 1, paths.length - 1)
  const read = (i: number) =>
    `${paths[i]!.toLocaleString('en-US')} paths: ${series.map((s) => `${s.name} ${money(s.steps[i]!.price)} ± ${money(1.96 * s.steps[i]!.standardError)}`).join(', ')}`

  function onPointer(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const at = event.clientX - box.left
    setActive(paths.reduce((best, count, i) => (Math.abs(x(count) - at) < Math.abs(x(paths[best]!) - at) ? i : best), 0))
  }
  function onKey(event: KeyboardEvent) {
    const move = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[event.key]
    const next = move ? index + move : event.key === 'Home' ? 0 : event.key === 'End' ? paths.length - 1 : null
    if (next === null) return
    event.preventDefault()
    setActive(Math.min(paths.length - 1, Math.max(0, next)))
  }

  const powers = Array.from({ length: Math.floor(last + 1e-9) - Math.ceil(first - 1e-9) + 1 }, (_, i) => 10 ** (Math.ceil(first - 1e-9) + i))
  return (
    <figure className="chart">
      <ul className="legend">
        {series.map((s) => (
          <li key={s.name}>
            <span className={`key key-${s.tone}`} aria-hidden="true" />
            {s.name}, with its 95% range
          </li>
        ))}
        <li>
          <span className="key key-dashed" aria-hidden="true" />
          Exact price
        </li>
      </ul>
      <div
        ref={frame}
        className="chart-frame"
        role="slider"
        tabIndex={0}
        aria-label="Estimate as paths are added. Use the arrow keys to read values."
        aria-valuemin={paths[0]}
        aria-valuemax={paths[paths.length - 1]}
        aria-valuenow={paths[index]}
        aria-valuetext={read(index)}
        onPointerMove={onPointer}
        onPointerDown={onPointer}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={onKey}
      >
        <svg width={width} height={HEIGHT} aria-hidden="true">
          <clipPath id={clip}>
            <rect x={PAD.left} y={0} width={Math.max(0, inner)} height={HEIGHT - PAD.bottom + 1} />
          </clipPath>
          {niceTicks(exact - reach, exact + reach, 5).map((tick) => (
            <g key={tick}>
              <line className="grid" x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} />
              <text className="tick" x={PAD.left - 8} y={y(tick) + 4} textAnchor="end">
                {money(tick)}
              </text>
            </g>
          ))}
          {powers.map((count) => (
            <text key={count} className="tick" x={x(count)} y={HEIGHT - 12} textAnchor={x(count) > width - 40 ? 'end' : 'middle'}>
              {count.toLocaleString('en-US', { notation: width < 460 ? 'compact' : 'standard' })}
            </text>
          ))}
          <g clipPath={`url(#${clip})`}>
            {series.map((s) => (
              <path key={s.name} className={`band band-${s.tone}`} d={band(s.steps)} />
            ))}
            {series.map((s) => (
              <path key={s.name} className={`line line-${s.tone}`} d={line(s.steps)} />
            ))}
            <line className="marker exact" x1={PAD.left} x2={width - PAD.right} y1={y(exact)} y2={y(exact)} />
          </g>
          {active !== null && <line className="cross" x1={x(paths[index]!)} x2={x(paths[index]!)} y1={PAD.top} y2={HEIGHT - PAD.bottom} />}
        </svg>
      </div>
      <figcaption className="hint" data-testid="convergence">
        {active === null ? 'More paths narrow the range. Four times as many halve it.' : read(index)}
      </figcaption>
      <details className="table-view">
        <summary>View as a table</summary>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Estimates as paths are added, as a table">
          <table>
            <thead>
              <tr>
                <th scope="col">Paths</th>
                {series.map((s) => (
                  <th key={s.name} scope="col">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {paths.map((count, i) =>
                // Every fifth point, counted back so the final answer is included.
                (paths.length - 1 - i) % 5 === 0 ? (
                  <tr key={count}>
                    <th scope="row">{count.toLocaleString('en-US')}</th>
                    {series.map((s) => (
                      <td key={s.name}>
                        {money(s.steps[i]!.price)} ± {money(1.96 * s.steps[i]!.standardError)}
                      </td>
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
