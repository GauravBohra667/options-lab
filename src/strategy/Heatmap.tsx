import { useEffect, useRef, useState } from 'react'
import { money, shortMoney } from '../lib/format'

interface Props {
  /** Whole days from now, first to last. */
  columns: number[]
  /** Highest first. */
  spots: number[]
  /** One row per column above, one value per spot. */
  values: number[][]
  now: number
  volShift: number
}

const DAY = 24 * 60 * 60 * 1000
const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })

/** Profit by share price and date. A real table, with a signed number in every cell. */
export function Heatmap({ columns, spots, values, now, volShift }: Props) {
  const frame = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(800)
  const [today] = useState(() => Date.now())

  useEffect(() => {
    if (!frame.current) return
    const observer = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width))
    observer.observe(frame.current)
    return () => observer.disconnect()
  }, [])

  // Show as many dates as fit, evenly spread, always keeping today and expiry.
  const last = columns.length - 1
  const fit = Math.min(columns.length, Math.max(3, Math.floor((width - 64) / 56)))
  const shown = [...new Set(Array.from({ length: fit }, (_, i) => Math.round((i * last) / Math.max(1, fit - 1))))]
  const largest = Math.max(...values.flat().map(Math.abs), 0.01)

  return (
    <section className="panel" aria-labelledby="heat-title">
      <h2 id="heat-title">Profit or loss by price and date</h2>
      <p className="hint">
        Read across to see time pass, and down to see the share fall. A + is a profit and a − is a loss. Stronger colour
        means a bigger amount.
        {volShift !== 0 && ` Includes your what-if volatility change of ${volShift > 0 ? '+' : '−'}${Math.abs(volShift)} points.`}
      </p>
      <div ref={frame} className="heat">
        <table>
          <caption className="visually-hidden">Profit or loss for each share price and date</caption>
          <thead>
            <tr>
              <th scope="col">Share price</th>
              {shown.map((i) => {
                const day = columns[i]!
                return (
                  <th key={i} scope="col">
                    {i === last ? 'Expiry' : i === 0 ? 'Today' : `${Math.round(day)} ${Math.round(day) === 1 ? 'day' : 'days'}`}
                    <span>{dateFormat.format(today + day * DAY)}</span>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {spots.map((spot, row) => (
              <tr key={spot} className={spot === now ? 'now' : undefined}>
                <th scope="row">
                  {money(spot).replace(/\.00$/, '')}
                  {spot === now && <span>Price now</span>}
                </th>
                {shown.map((i) => {
                  const value = values[i]![row]!
                  const strength = Math.sqrt(Math.abs(value) / largest)
                  const flat = Math.abs(value) < 0.005
                  return (
                    <td
                      key={i}
                      style={
                        flat
                          ? undefined
                          : {
                              background: `color-mix(in srgb, var(${value > 0 ? '--profit' : '--loss'}) ${(8 + 47 * strength).toFixed(0)}%, var(--panel))`,
                            }
                      }
                    >
                      {flat ? '$0' : shortMoney(value)}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
