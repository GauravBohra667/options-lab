# Testing, speed and limitations

[Back to the README](../README.md)

## How it was tested

| Check | Result required |
|---|---|
| Published examples from Hull, from Haug, and from Longstaff and Schwartz (2001) | Agree to the printed decimals. The Longstaff-Schwartz American prices allow 1.1 cents, because they use 50 exercise dates a year |
| 270 prices and their Greeks from a separate 60-digit calculation ([script](../scripts/reference_values.py)) | Within 1e-12, in native Rust and again in WebAssembly |
| Put-call parity | Within 1e-11 across 320 options |
| Greeks against finite differences | Within 2e-6 for 480 options (relative, for values above 1) |
| Tree against Black-Scholes-Merton | Under $0.003 at 2,000 steps, and at least 10 times closer than at 50 |
| Implied volatility round trips | Price recovered within 1e-11, or shown to hold no volatility information |
| Strategies from Hull (bull spread and butterfly), and the limits of all eight presets | Exact |
| 2,000 random positions of up to 6 legs against a brute-force scan of 1,600 prices | Same limits, break-evens and profitable ranges |
| Position Greeks against finite differences | Within $0.01 |
| Hull's 20-week delta hedging example (weekly prices also printed in [arXiv:math/0703714](https://arxiv.org/abs/math/0703714)) | Cost of $263,300 matched within $300. Hull rounds deltas to three places |
| Average hedged profit against theory: the option's price at the real volatility less the price paid | Within 3.5 standard errors over 40,000 paths, in five setups |
| Jump prices from [d'Halluin, Forsyth and Vetzal (2005)](https://cs.uwaterloo.ca/~paforsyt/jump.pdf), with an average fall of 55% | Within 0.000005 |
| Jump prices from Haug's table, as corrected in [QuantLib's tests](https://github.com/lballabio/QuantLib/blob/master/test-suite/jumpdiffusion.cpp) | Within 0.01, their stated accuracy |
| Average hedged profit with jumps against Merton's formula | Within 3.5 standard errors over 40,000 paths, in three setups |
| Pace and size of simulated jumps, and the same path with jumps taken away | Match the chosen inputs, and the smooth moves are unchanged |
| The TypeScript version in the speed test against the engine | Same prices within 1e-9, and the same profit within 1e-7 on 60 paths of all six stories without jumps |
| Hedging error against the [Derman-Kamal](https://github.com/lballabio/QuantLib/blob/master/Examples/DiscreteHedging/DiscreteHedging.cpp) formula, for 25, 100 and 400 hedges | Within 8% |
| A hedged call against a hedged put with the same strike | Same profit on every path, within 1e-8 |
| Random numbers against the generators' published outputs | Exact |
| Monte Carlo 95% ranges, over 2,000 separate runs of each method on three options | Contain the exact price between 93% and 97% of the time, with no lean to either side |
| Monte Carlo error with four times the paths | Halves, within 5% |
| Every result quoted in the README and on the [maths page](maths.md) | Recalculated by the engine, and identical |
| Arbitrage checks against a search of every pair and triple of strikes, on 300 noisy chains | No violation missed. Butterfly results identical |
| A chain of fair prices, and the synthetic sample | No false alarms, and all six planted mistakes found |
| CSV files with other layouts, bad rows, unclear dates or no usable data | Read correctly, or refused with a reason |
| Share links | Round-trip exactly. Damaged or out-of-range links are refused |
| Browser tests at desktop and phone sizes | Pricing, edge cases, keyboard use, accessibility, offline use and updating to a new version |

Every push runs all of these. The app is published only if they pass, and the browser tests then run again on the live site.

## Rust against TypeScript

The app's [speed test](https://gauravbohra667.github.io/options-lab/#speed) runs both versions on your device. They follow the same steps and return the same answers. These are the medians of 15 rounds on a desktop PC (AMD Ryzen 5 3600, Windows 10, Chrome 158, 24 December 2026):

| Task | Rust | TypeScript | Result |
|---|---:|---:|---|
| Price 1,000 options with the formula | 172 µs | 141 µs | TypeScript 1.2 times as fast |
| Price one American option, 1,000-step tree | 931 µs | 1.27 ms | Rust 1.4 times as fast |
| Simulate 250 hedged paths of 45 days | 11.3 ms | 11.3 ms | Too close to call |

So Rust is not a clear win here. The times for Rust include passing numbers in and out of WebAssembly. Rust also brings its own versions of functions such as exp and log, where TypeScript uses the browser's. That is a deliberate choice: the results are then the same in every browser, and native tests check the same maths that ships. Other devices and browsers will give other times.

## Limitations

- Share prices move with fixed volatility, and smoothly unless you add jumps in the hedging simulator. Real volatility changes, and real jumps cluster around news instead of arriving at a steady average pace.
- The fair price with jumps assumes jump risk earns no reward, as Merton did. Real option prices usually charge for it.
- The hedging simulator keeps both volatilities fixed, trades the option at its model price, and assumes you can hold parts of a share, sell short freely, and borrow and lend at one interest rate. Tax and margin are ignored.
- Time runs evenly through nights and weekends. Real shares mostly move while markets are open.
- In a strategy, all options are European and share one expiry date, so calendar spreads are not possible. Sold American options can be exercised against you early, which is not shown.
- Strategy profit ignores trading costs, tax, margin, interest on cash and dividends received on shares.
- Dividends are a continuous yield, not payments on set dates. This matters most for American calls.
- Greeks and implied volatility use the European formula, even when American is selected.
- Implied volatility is imprecise when vega is tiny. The app says so when a one-cent price change would move it by over a point.
- The smile screen treats every option as European. Options on single US shares are American, so their puts, and calls near a dividend, can be flagged when they are fine.
- Arbitrage checks ignore trading costs and do not compare different expiries. If a file has one price instead of a bid and an ask, prices from different moments can look like arbitrage.
- Monte Carlo prices only European options here, where the exact formula is faster. It is there to show how simulation behaves.
- There is no live market data. The opening example and the sample chain are made up.

## Where things are

| Folder | Contents |
|---|---|
| `engine/` | The Rust pricing engine and its tests |
| `src/engine/` | The Web Worker and the bridge to WebAssembly |
| `src/hedge/` | The hedging simulator |
| `src/strategy/` | The strategy builder, presets and share links |
| `src/pricer/` | The single option screen, including Monte Carlo |
| `src/smile/` | The CSV reader, the smile and the [synthetic sample](../scripts/sample_chain.py) |
| `src/speed/` | The TypeScript version and the speed test |
| `src/summary/` | The downloadable images |
| `e2e/` | Browser tests |
