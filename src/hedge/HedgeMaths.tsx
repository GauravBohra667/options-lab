import type { HedgePath } from '../engine/protocol'
import { money, number, percent, signedMoney } from '../lib/format'
import { type Inputs, PATHS } from './hedge'

export function HedgeMaths({ inputs, path }: { inputs: Inputs; path: HedgePath }) {
  const { parts } = path
  return (
    <details className="panel maths">
      <summary>
        <h2>Show the maths</h2>
      </summary>
      <h3>The share price</h3>
      <div className="formulas">
        <p>Next price = price × e^((μ − q − σ²/2)Δt + σ√Δt × Z)</p>
      </div>
      <p>
        Z is a random draw from the normal distribution, σ is the real volatility ({percent(inputs.realised, 0)}), μ the
        yearly return ({percent(inputs.drift, 0)}) and Δt a quarter of a day. Path numbers and random numbers are fixed,
        so the same inputs always give the same {PATHS.toLocaleString('en-US')} paths.
      </p>
      {inputs.jumpRate > 0 && (
        <>
          <h3>The jumps</h3>
          <div className="formulas">
            <p>Each jump: price = price × e^(m + δZ), with m = ln(1 + k) − δ²/2</p>
            <p>Jumps in a step: random, λΔt on average</p>
            <p>Yearly return between jumps = μ − λk</p>
          </div>
          <p>
            This is Merton’s jump-diffusion model. The share jumps λ = {number(inputs.jumpRate, 1)} times a year on average, by
            k = {percent(inputs.jumpSize)} on average, with a spread δ of {percent(inputs.jumpSpread)}. The return between
            jumps is adjusted so that jumps leave the average return alone. They draw their own random numbers, so the
            smooth moves on each path are the same with or without them.
          </p>
        </>
      )}
      <h3>The hedge</h3>
      <p>
        At each hedge, shares are traded until they equal minus the option’s delta, worked out at the volatility you
        traded at ({percent(inputs.implied, 0)}). Cash left over earns interest, and cash borrowed pays it.
      </p>
      <h3>The breakdown</h3>
      <div className="formulas">
        <p>Delta = (option delta + shares held) × ΔS</p>
        <p>Gamma = ½ × gamma × ΔS²</p>
        <p>Theta = theta × Δt</p>
        {inputs.jumpRate > 0 && <p>Jumps = profit in steps with a jump − theta, interest, dividends and costs</p>}
        <p>
          Remainder = profit − all the other lines = <b>{signedMoney(parts.remainder)}</b>
        </p>
      </div>
      <p>
        Each is added up every quarter day, using the Greeks from the start of that step. On this path the option’s own
        delta made {signedMoney(parts.optionDelta)} and the shares made {signedMoney(parts.hedgeDelta)}, which leaves{' '}
        {signedMoney(parts.optionDelta + parts.hedgeDelta)}. The remainder is measured, never spread over the other
        lines.
      </p>
      <h3>The edge</h3>
      <p>
        The option traded at {money(path.tradedPrice)} a share. {inputs.jumpRate > 0 ? 'With the volatility and jumps the share really has' : 'At the volatility the share really has'}, it is worth{' '}
        {money(path.fairPrice)}. When the share’s yearly return equals the interest rate and trades are free, the average
        profit must equal that difference plus interest, however often you hedge. The tests check this.
      </p>
      <h3>What the model assumes</h3>
      <ul>
        <li>
          The share moves at one fixed volatility, day and night, weekends included.{' '}
          {inputs.jumpRate > 0
            ? 'Jumps come at random, at a steady average pace. Real ones cluster around news and results.'
            : 'Real prices jump. Add jumps in the controls to see what that does.'}
        </li>
        {inputs.jumpRate > 0 && (
          <li>You hedge with the ordinary formula, which knows nothing about jumps, as if they came as a surprise.</li>
        )}
        <li>The volatility used to value the option never changes along the way.</li>
        <li>The option is European, trades at its model price, and is held to expiry. Only share trades have a cost.</li>
        <li>You can hold parts of a share, sell short freely, and borrow or lend at the same interest rate.</li>
        <li>Tax and margin are ignored.</li>
      </ul>
    </details>
  )
}
