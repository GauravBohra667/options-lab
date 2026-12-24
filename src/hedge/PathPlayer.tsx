import { useEffect, useRef } from 'react'
import { Amount } from '../components/Amount'
import { Term } from '../components/Term'
import type { CrowdPath, HedgePath } from '../engine/protocol'
import { days as inDays, money, number, signedMoney } from '../lib/format'
import { type Inputs, STEPS_PER_DAY } from './hedge'
import { madeMoney, TimeCharts } from './TimeCharts'
import { usePlayback } from './usePlayback'

interface Props {
  path: HedgePath
  crowd: CrowdPath[]
  strike: number
  frequency: Inputs['frequency']
  /** Changes when a different path or story is chosen, which plays it. */
  playKey: string
}

export function PathPlayer({ path, crowd, strike, frequency, playKey }: Props) {
  const { at, playing, finished, seek, toggle, restart } = usePlayback(true)
  const played = useRef(playKey)
  useEffect(() => {
    if (played.current === playKey) return
    played.current = playKey
    restart()
  }, [playKey, restart])

  const steps = path.spots.length - 1
  const step = at * steps
  const index = Math.round(step)
  const spot = path.spots[index]!
  const shares = path.shares[index]!
  const profit = path.profits[index]!
  const totalDays = steps / STEPS_PER_DAY
  const day = Math.floor(index / STEPS_PER_DAY)
  const jumps = path.jumps[index]!
  const jumpsAtAll = path.jumps[steps]! > 0
  const winners = crowd.filter((other) => madeMoney(other)).length
  const holding =
    frequency === 'never' ? 'No hedge' : index === steps ? 'Hedge closed' : `${number(Math.abs(shares), 1)} shares ${shares < 0 ? 'sold short' : 'held'}`

  return (
    <>
      <div className="readings">
        <p className="outcome">
          <span data-testid="running">
            <Amount value={profit} />
          </span>
          <Term name="running">{index === steps ? 'Final profit or loss' : 'Profit or loss so far'}</Term>
        </p>
        <dl className="moment">
          <div>
            <dt>Day</dt>
            <dd>
              {day} of {totalDays}
            </dd>
          </div>
          <div>
            <dt>Share price</dt>
            <dd>{money(spot)}</dd>
          </div>
          <div>
            <dt>
              <Term name="hedge">Hedge</Term>
            </dt>
            <dd data-testid="hedge">{holding}</dd>
          </div>
        </dl>
      </div>
      <div className="player">
        <button type="button" className="accent-button" onClick={toggle}>
          {playing ? 'Pause' : finished ? 'Play again' : 'Play'}
        </button>
        <input
          type="range"
          aria-label="Day on the path"
          aria-valuetext={`Day ${day} of ${totalDays}: share ${money(spot)}, ${holding.toLowerCase()}, ${signedMoney(profit)}`}
          min={0}
          max={steps}
          step={1}
          value={index}
          style={{ '--fill': `${at * 100}%` } as React.CSSProperties}
          onChange={(event) => seek(Number(event.target.value) / steps)}
        />
      </div>
      <ul className="legend crowd-legend" data-testid="crowd">
        <li>
          <span className="key key-ink" aria-hidden="true" />
          This path
        </li>
        <li>
          <span className="key key-up" aria-hidden="true" />
          {winners} of {crowd.length} futures made money
        </li>
        <li>
          <span className="key key-down" aria-hidden="true" />
          {crowd.length - winners} lost money
        </li>
        {jumpsAtAll && (
          <li data-testid="jumps">
            <span className="key key-jump" aria-hidden="true" />
            {jumps} {jumps === 1 ? 'jump' : 'jumps'} on this path{index === steps ? '' : ' so far'}
          </li>
        )}
      </ul>
      <TimeCharts path={path} crowd={crowd} strike={strike} step={step} onSeek={seek} />
      <details className="table-view">
        <summary>View as a table</summary>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="This path, as a table">
          <table>
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">Share price</th>
                <th scope="col">Shares held</th>
                <th scope="col">Profit so far</th>
              </tr>
            </thead>
            <tbody>
              {tableDays(totalDays).map((d) => {
                const i = d * STEPS_PER_DAY
                return (
                  <tr key={d}>
                    <th scope="row">{d}</th>
                    <td>{money(path.spots[i]!)}</td>
                    <td>{number(path.shares[i]!, 1)}</td>
                    <td>{signedMoney(path.profits[i]!)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </details>
      <p className="visually-hidden" role="status">
        {finished ? `The path ended after ${inDays(totalDays)} with ${signedMoney(path.profits[steps]!)}.` : ''}
      </p>
    </>
  )
}

/** Every day, or evenly spaced ones for long paths, always with the last. */
function tableDays(total: number): number[] {
  const every = Math.ceil(total / 60)
  const list = Array.from({ length: Math.floor(total / every) + 1 }, (_, i) => i * every)
  return list[list.length - 1] === total ? list : [...list, total]
}
