/** Plain-English definitions for every technical term on screen. */
export const GLOSSARY = {
  option: 'A contract giving its owner the right, but not the duty, to trade a share at a fixed price.',
  call: 'The right to buy the share at the strike price. It gains value when the share rises.',
  put: 'The right to sell the share at the strike price. It gains value when the share falls.',
  european: 'Can be used only on the expiry date itself.',
  american: 'Can be used on any day up to expiry. That extra freedom can make it worth more.',
  spot: 'What one share costs right now. Traders call it the spot price.',
  strike: 'The fixed price at which the owner can buy (call) or sell (put) the share.',
  expiry: 'The last day the option can be used. After that it is worthless. Counted here in calendar days.',
  volatility:
    'How much the share price tends to swing in a year. At 20%, it should end about two years in three within roughly 20% of where it was expected to be. Bigger swings make options worth more.',
  rate: 'What cash earns with no risk, per year. It affects how much money due at expiry is worth today.',
  dividend: 'Cash the share pays its owners each year, as a percentage of its price. Option holders do not receive it.',
  value: 'What the model says a fair price is, for an option on one share.',
  breakeven: 'The share price at expiry where the payoff exactly covers what you paid.',
  payoff: 'What the option pays if used at expiry, before subtracting what it cost.',
  premium: 'The extra an American option is worth because it can be used early.',
  delta: 'How much the option gains if the share rises by $1. It is also the number of shares needed to offset the option.',
  gamma: 'How much delta itself changes if the share rises by $1. High gamma means the risk shifts quickly.',
  vega: 'How much the option gains if volatility rises by 1 percentage point, for example from 20% to 21%.',
  theta: 'How much value the option gains or loses as one calendar day passes. Usually a loss for the owner.',
  rho: 'How much the option gains if interest rates rise by 1 percentage point.',
  marketPrice: 'What the option is actually trading at. Between the buy and sell quotes is a good choice.',
  impliedVol: 'The volatility that makes the model agree with a price seen in the market. It shows how much movement the market expects.',
  newton: 'A fast way to solve an equation: follow the slope to a better guess, then repeat.',
  bisection: 'A slow but certain way to solve an equation: keep halving the range that must hold the answer.',
  tree: 'A grid of possible share prices, moving up or down at each small step. It checks at every point whether using the option early is best.',
  controlVariate: 'A way to cancel error: use the tree only for the difference between American and European, then add the exact European price.',
} as const

export type TermKey = keyof typeof GLOSSARY
