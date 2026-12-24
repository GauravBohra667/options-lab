/**
 * The same calculations as the Rust engine, in plain TypeScript. The app never
 * uses these for its results. They exist to be raced against the engine, so
 * they follow the same steps and are written to be fast: typed arrays, no
 * objects in the inner loops, and the browser's own Math functions.
 */
import type { Contract, EngineHedge } from '../engine/protocol'

/*
 * erfc follows FreeBSD's s_erf.c, as the engine's maths library does.
 *
 * Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
 *
 * Developed at SunPro, a Sun Microsystems, Inc. business.
 * Permission to use, copy, modify, and distribute this
 * software is freely granted, provided that this notice
 * is preserved.
 */
function erfc(x: number): number {
  const size = Math.abs(x)
  if (size < 0.84375) {
    const z = x * x
    const r = 0.12837916709551256 + z * (-0.3250421072470015 + z * (-0.02848174957559851 + z * (-0.005770270296489442 + z * (-0.000023763016656650163))))
    const s = 1 + z * (0.39791722395915535 + z * (0.0650222499887673 + z * (0.005081306281875766 + z * (0.00013249473800432164 + z * (-0.000003960228278775368)))))
    const y = r / s
    return x < 0.25 ? 1 - (x + x * y) : 0.5 - (x - 0.5 + x * y)
  }
  if (size >= 28) return x < 0 ? 2 : 0
  let value: number
  if (size < 1.25) {
    const s = size - 1
    const p = -0.0023621185607526594 + s * (0.41485611868374833 + s * (-0.3722078760357013 + s * (0.31834661990116175 + s * (-0.11089469428239668 + s * (0.035478304325618236 + s * (-0.002166375594868791))))))
    const q = 1 + s * (0.10642088040084423 + s * (0.540397917702171 + s * (0.07182865441419627 + s * (0.12617121980876164 + s * (0.01363708391202905 + s * (0.011984499846799107))))))
    value = 1 - 0.8450629115104675 - p / q
  } else {
    const s = 1 / (x * x)
    let r: number
    let t: number
    if (size < 1 / 0.35) {
      r = -0.009864944034847148 + s * (-0.6938585727071818 + s * (-10.558626225323291 + s * (-62.375332450326006 + s * (-162.39666946257347 + s * (-184.60509290671104 + s * (-81.2874355063066 + s * (-9.814329344169145)))))))
      t = 1 + s * (19.651271667439257 + s * (137.65775414351904 + s * (434.56587747522923 + s * (645.3872717332679 + s * (429.00814002756783 + s * (108.63500554177944 + s * (6.570249770319282 + s * (-0.0604244152148581))))))))
    } else {
      r = -0.0098649429247001 + s * (-0.799283237680523 + s * (-17.757954917754752 + s * (-160.63638485582192 + s * (-637.5664433683896 + s * (-1025.0951316110772 + s * (-483.5191916086514))))))
      t = 1 + s * (30.33806074348246 + s * (325.7925129965739 + s * (1536.729586084437 + s * (3199.8582195085955 + s * (2553.0504064331644 + s * (474.52854120695537 + s * (-22.44095244658582)))))))
    }
    // Squaring a shorter number is exact, and the second factor corrects for it.
    const z = Math.fround(size)
    value = (Math.exp(-z * z - 0.5625) * Math.exp((z - size) * (z + size) + r / t)) / size
  }
  return x < 0 ? 2 - value : value
}

const cdf = (x: number) => 0.5 * erfc(-x * Math.SQRT1_2)

/** Below this total volatility the outcome is certain. */
const CERTAIN = 1e-9

function firstD(spot: number, strike: number, drift: number, totalVol: number) {
  const moneyness = Math.log(spot / strike) + drift
  if (totalVol < CERTAIN) return Math.abs(moneyness) <= 1e-14 ? 0 : Math.sign(moneyness) * Infinity
  return moneyness / totalVol + 0.5 * totalVol
}

/** Black-Scholes-Merton price at each share price. */
export function prices(c: Contract, spots: number[]): number[] {
  return spots.map((spot) => price(c, spot, c.time))
}

function price(c: Contract, spot: number, time: number) {
  const sign = c.kind === 'call' ? 1 : -1
  const totalVol = c.vol * Math.sqrt(time)
  const d1 = firstD(spot, c.strike, (c.rate - c.dividend) * time, totalVol)
  const d2 = totalVol < CERTAIN ? d1 : d1 - totalVol
  const value =
    spot * Math.exp(-c.dividend * time) * cdf(sign * d1) - c.strike * Math.exp(-c.rate * time) * cdf(sign * d2)
  return Math.max(0, sign * value)
}

/** American price on a Cox-Ross-Rubinstein tree, with the control variate. */
export function american(c: Contract, steps: number): number {
  const sign = c.kind === 'call' ? 1 : -1
  const dt = c.time / steps
  const jump = c.vol * Math.sqrt(dt)
  const [up, down] = [Math.exp(jump), Math.exp(-jump)]
  const chance = (Math.exp((c.rate - c.dividend) * dt) - down) / (up - down)
  if (!(chance >= 0 && chance <= 1)) throw new Error('This comparison does not cover such a low volatility.')
  const discount = Math.exp(-c.rate * dt)
  const weightUp = discount * chance
  const weightDown = discount * (1 - chance)
  const ratio = up / down

  const early = new Float64Array(steps + 1)
  let node = c.spot * down ** steps
  for (let i = 0; i <= steps; i++) {
    early[i] = Math.max(0, sign * (node - c.strike))
    node *= ratio
  }
  const europe = early.slice()
  for (let step = steps - 1; step >= 0; step--) {
    node = c.spot * down ** step
    for (let i = 0; i <= step; i++) {
      europe[i] = weightUp * europe[i + 1]! + weightDown * europe[i]!
      const hold = weightUp * early[i + 1]! + weightDown * early[i]!
      const exercise = sign * (node - c.strike)
      early[i] = hold > exercise ? hold : exercise
      node *= ratio
    }
  }
  const intrinsic = Math.max(0, sign * (c.spot - c.strike))
  const european = price(c, c.spot, c.time)
  if (intrinsic > 0 && early[0]! <= intrinsic * (1 + 1e-12)) return Math.max(intrinsic, european)
  return Math.max(european + Math.max(0, early[0]! - europe[0]!), intrinsic)
}

const MASK = (1n << 64n) - 1n
const GOLDEN = 0x9e3779b97f4a7c15n

/** SplitMix64. Only used to start each path, so BigInt is fast enough. */
function mix(state: bigint) {
  let z = (state ^ (state >> 30n)) & MASK
  z = (z * 0xbf58476d1ce4e5b9n) & MASK
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK
  return z ^ (z >> 31n)
}

/**
 * xoshiro256++ on pairs of 32-bit halves, because JavaScript has no fast 64-bit
 * integers. Halves are low, high. Draws match the engine's exactly.
 */
class Random {
  private readonly s = new Int32Array(8)
  private spare = NaN

  start(seed: number, path: number) {
    let state = (mix((BigInt(seed) + GOLDEN) & MASK) + BigInt(path) * 0xd1342543de82ef95n) & MASK
    for (let i = 0; i < 4; i++) {
      state = (state + GOLDEN) & MASK
      const word = mix(state)
      this.s[2 * i] = Number(word & 0xffffffffn)
      this.s[2 * i + 1] = Number(word >> 32n)
    }
    this.spare = NaN
  }

  private uniform() {
    const s = this.s
    const [aLow, aHigh, bLow, bHigh] = [s[0]!, s[1]!, s[2]!, s[3]!]
    // (a + d) rotated left by 23, plus a.
    const sumLow = (aLow >>> 0) + (s[6]! >>> 0)
    const low = sumLow | 0
    const high = (aHigh + s[7]! + (sumLow > 0xffffffff ? 1 : 0)) | 0
    const turnedLow = (low << 23) | (high >>> 9)
    const turnedHigh = (high << 23) | (low >>> 9)
    const outLow = (turnedLow >>> 0) + (aLow >>> 0)
    const outHigh = (turnedHigh + aHigh + (outLow > 0xffffffff ? 1 : 0)) >>> 0

    const tLow = bLow << 17
    const tHigh = (bHigh << 17) | (bLow >>> 15)
    const cLow = s[4]! ^ aLow
    const cHigh = s[5]! ^ aHigh
    const dLow = s[6]! ^ bLow
    const dHigh = s[7]! ^ bHigh
    s[2] = bLow ^ cLow
    s[3] = bHigh ^ cHigh
    s[0] = aLow ^ dLow
    s[1] = aHigh ^ dHigh
    s[4] = cLow ^ tLow
    s[5] = cHigh ^ tHigh
    // Rotated left by 45, which is a swap of the halves and then by 13.
    s[6] = (dHigh << 13) | (dLow >>> 19)
    s[7] = (dLow << 13) | (dHigh >>> 19)
    return (outHigh * 2 ** 21 + ((outLow | 0) >>> 11) + 1) / 2 ** 53
  }

  normal() {
    if (this.spare === this.spare) {
      const spare = this.spare
      this.spare = NaN
      return spare
    }
    const radius = Math.sqrt(-2 * Math.log(this.uniform()))
    const angle = 2 * Math.PI * this.uniform()
    this.spare = radius * Math.sin(angle)
    return radius * Math.cos(angle)
  }
}

/** Final profit of each path. The same steps as `Hedge::run`, without jumps. */
export function hedgeProfits(h: EngineHedge, first: number, count: number): number[] {
  const { option: c, quantity, steps, hedgeEvery, cost } = h
  if (h.jumps.rate !== 0) throw new Error('This comparison does not cover jumps.')
  const sign = c.kind === 'call' ? 1 : -1
  const step = c.time / steps
  const trend = (h.drift - c.dividend - 0.5 * h.realised * h.realised) * step
  const swing = h.realised * Math.sqrt(step)
  const growth = Math.exp(c.rate * step) - 1
  const payout = Math.exp(c.dividend * step) - 1
  const random = new Random()

  // The engine works out every Greek at every step to split up the profit. So
  // does this, or it would be doing less work. The sum keeps them in use.
  const greeks = new Float64Array(4)
  function value(spot: number, time: number) {
    const root = Math.sqrt(time)
    const totalVol = c.vol * root
    const d1 = firstD(spot, c.strike, (c.rate - c.dividend) * time, totalVol)
    const certain = totalVol < CERTAIN
    const n1 = cdf(sign * d1)
    const n2 = cdf(sign * (certain ? d1 : d1 - totalVol))
    const fade = Math.exp(-c.dividend * time)
    const spotNow = spot * fade
    const strikeNow = c.strike * Math.exp(-c.rate * time)
    const density = 0.3989422804014327 * Math.exp(-0.5 * d1 * d1)
    const carry = sign * (c.dividend * spotNow * n1 - c.rate * strikeNow * n2)
    greeks[0] = Math.max(0, sign * (spotNow * n1 - strikeNow * n2))
    greeks[1] = sign * fade * n1
    greeks[2] = certain ? 0 : (spotNow * density) / (spot * spot * totalVol)
    greeks[3] = certain ? carry : carry - (spotNow * density * c.vol) / (2 * root)
  }

  const results: number[] = []
  for (let path = first; path < first + count; path++) {
    random.start(h.seed, path)
    let spot = c.spot
    value(spot, c.time)
    let shares = hedgeEvery === 0 ? 0 : -quantity * greeks[1]!
    let costs = -cost * Math.abs(shares * spot)
    let cash = costs - quantity * greeks[0]! - shares * spot
    let profit = costs
    let [optionDelta, hedgeDelta, gamma, theta, interestSum, dividendSum, squares] = [0, 0, 0, 0, 0, 0, 0]
    let remainder = 0
    for (let i = 1; i <= steps; i++) {
      const next = spot * Math.exp(trend + swing * random.normal())
      const change = next - spot
      const log = Math.log(next / spot)
      squares += log * log
      optionDelta += quantity * greeks[1]! * change
      hedgeDelta += shares * change
      gamma += 0.5 * quantity * greeks[2]! * change * change
      theta += quantity * greeks[3]! * step
      const interest = cash * growth
      const dividends = shares * next * payout
      interestSum += interest
      dividendSum += dividends
      spot = next
      const isLast = i === steps
      let trade = 0
      if (isLast) {
        trade = -shares
        greeks[0] = price(c, spot, 0)
      } else {
        value(spot, c.time - step * i)
        if (hedgeEvery > 0 && i % hedgeEvery === 0) trade = -quantity * greeks[1]! - shares
      }
      const fee = cost * Math.abs(trade * spot)
      costs -= fee
      shares = isLast ? 0 : shares + trade
      cash += interest + dividends - trade * spot - fee
      profit = quantity * greeks[0]! + shares * spot + cash
      remainder = profit - (optionDelta + hedgeDelta + gamma + theta + interestSum + dividendSum + costs)
    }
    // Neither is ever true. They stop the compiler from skipping unused work.
    if (squares < 0 || remainder === Infinity) throw new Error('Impossible result.')
    results.push(profit)
  }
  return results
}
