# Options Lab

**[Open the live app](https://gauravbohra667.github.io/options-lab/)** (no install or sign-up)

Can you profit from an option without guessing which way the share will go? Watch one being hedged day by day, see where the profit or loss came from, then run the same trade 5,000 times. Free, private and usable offline.

![The hedging simulator in Options Lab: 60 possible share prices and the profit or loss each one led to](docs/screenshots/hedge-desktop.png)

> **For education, not financial advice.** Results come from simplified models, not live market data.

## What it does

**Hedging simulator**
- Buys or sells an option at one volatility while the share really moves at another
- Hedges with shares as often as you choose, from four times a day to never, with a trading cost
- Animates one path in front of 60 others, green where they made money and red where they lost, so you can see at a glance what hedging changes
- Splits the result into delta, gamma, theta, interest, dividends, trading costs and a remainder, then explains it in plain English
- Runs 5,000 paths in about a quarter of a second (45 days, on a desktop PC) and lets you replay the best, typical or worst

**Strategies**
- Builds positions of up to 6 option or share legs, with eight ready-made strategies
- Shows the exact maximum profit, maximum loss and break-evens, and says "unlimited" only where it is true
- Shows profit at expiry and today, with sliders for share price, time and volatility
- Maps profit and loss by price and date, with a signed number in every cell
- Shares a position as a link. The position is stored after the `#`, which browsers never send to a server

**Single options**
- Prices European calls and puts with Black-Scholes-Merton, including a dividend yield
- Prices American options on a binomial tree and shows the early exercise premium
- Shows delta, gamma, vega, theta and rho in everyday units
- Works backwards from a market price to its implied volatility, and explains prices that are impossible
- Prices the same option by Monte Carlo, plain or with antithetic pairs and a control variate, and charts each estimate closing in on the exact price with its 95% range

**Volatility smile**
- Opens a CSV of option prices and plots the implied volatility of each strike. The file is read in your browser and never uploaded
- Flags bad quotes: crossed, one-sided, repeated or very wide
- Finds prices that would allow a risk-free profit, and names the trade in plain English
- Notices when the share price you entered does not fit the quotes, and offers the one that does
- Starts on a made-up sample, labelled synthetic, with six planted mistakes to find

**Everywhere**
- Explains every technical term in plain English, with the working available under "Show the maths"
- Installs as an app and works offline after the first visit

<img src="docs/screenshots/hedge-mobile.png" alt="The hedging simulator on a phone" width="220"> <img src="docs/screenshots/strategy-desktop.png" alt="The strategy builder" width="560">

<img src="docs/screenshots/smile-desktop.png" alt="The volatility smile screen, showing its synthetic sample" width="400"> <img src="docs/screenshots/pricer-desktop.png" alt="The single option screen" width="400">

### CSV format

```csv
type,strike,days,bid,ask,underlying
call,100,30,2.40,2.50,100
put,100,30,2.10,2.20,100
```

The column order does not matter, and common names such as `dte`, `option type` and `strike price` work too. Use `expiry` with a date instead of `days` if you prefer. A date like 03/04/2027 is refused unless other rows show which number is the month. `underlying` is optional and sets the share price. The limits are 5,000 rows and 2 MB.

## The maths

**European options.** With share price *S*, strike *K*, years to expiry *T*, interest rate *r*, dividend yield *q* and volatility *σ*:

```
d1 = [ln(S/K) + (r − q + σ²/2)T] / (σ√T)        d2 = d1 − σ√T
call = S e^(−qT) N(d1) − K e^(−rT) N(d2)
put  = K e^(−rT) N(−d2) − S e^(−qT) N(−d1)
```

**Greeks.** All are exact formulas, shown per option on one share:

| Greek | Unit on screen |
|---|---|
| Delta | $ per $1 rise in the share |
| Gamma | change in delta per $1 rise in the share |
| Vega | $ per 1 percentage point of volatility |
| Theta | $ per calendar day (a year is 365 days) |
| Rho | $ per 1 percentage point of interest rate |

**American options.** A Cox-Ross-Rubinstein tree with 1,000 steps prices the American and European versions together. Their difference is the early exercise premium, which is added to the exact European price (the control variate of Hull and White, 1988). At very low volatility the usual tree needs a probability above one, so the engine switches to a tree centred on the forward price.

**Implied volatility.** Newton's method, starting where vega peaks (Manaster and Koehler, 1982). It works on the out-of-the-money side of put-call parity to keep precision. A bracket always contains the answer, and any step that would leave it is replaced by bisection.

**Strategies.** Profit is the sum over legs of *shares × (value − opening price)*, where shares are contracts × the contract size, negative when sold. At expiry this is made of straight lines that bend only at the strikes. Checking each bend, a share price of zero and the slope beyond the highest strike therefore gives exact limits and break-evens, with no searching.

**Hedging.** The share follows geometric Brownian motion in quarter-day steps, each drawn exactly from its lognormal distribution. The hedge holds minus the option's delta, worked out at the implied volatility. Cash earns or pays interest. Over each step the change in value is split up:

```
delta     = (option delta + shares held) × ΔS
gamma     = ½ × gamma × ΔS²
theta     = theta × Δt
remainder = profit − delta − gamma − theta − interest − dividends − trading costs
```

The remainder is always shown, never spread over the other lines. Random numbers come from xoshiro256++ with a fixed seed and one stream per path, so any path can be replayed exactly.

**Monte Carlo.** The share price at expiry is drawn exactly, so there is no time-step error. Antithetic sampling averages the payoffs from *Z* and −*Z* and treats each pair as one result. The control variate is the discounted share price, whose average is known to be *S* e^(−qT). Its weight comes from the same paths, which adds a bias far smaller than the standard error. Each method uses the same number of payoffs, so they can be compared fairly.

**Arbitrage checks.** For each expiry, the engine checks the lowest and highest possible price, the order of prices by strike, the gap between any two strikes, whether any price rises above the line between two others (a butterfly), and put-call parity. Every check buys at the ask and sells at the bid. A quote that is impossible on its own is left out of the comparisons between strikes, so it does not cast doubt on its neighbours.

## How it was tested

| Check | Result required |
|---|---|
| Published examples from Hull, from Haug, and from Longstaff and Schwartz (2001) | Agree to the printed decimals. The Longstaff-Schwartz American prices allow 1.1 cents, because they use 50 exercise dates a year |
| 270 prices and their Greeks from a separate 60-digit calculation ([script](scripts/reference_values.py)) | Within 1e-12, in native Rust and again in WebAssembly |
| Put-call parity | Within 1e-11 across 320 options |
| Greeks against finite differences | Within 2e-6 for 480 options (relative, for values above 1) |
| Tree against Black-Scholes-Merton | Under $0.003 at 2,000 steps, and at least 10 times closer than at 50 |
| Implied volatility round trips | Price recovered within 1e-11, or shown to hold no volatility information |
| Strategies from Hull (bull spread and butterfly), and the limits of all eight presets | Exact |
| 2,000 random positions of up to 6 legs against a brute-force scan of 1,600 prices | Same limits, break-evens and profitable ranges |
| Position Greeks against finite differences | Within $0.01 |
| Hull's 20-week delta hedging example (weekly prices also printed in [arXiv:math/0703714](https://arxiv.org/abs/math/0703714)) | Cost of $263,300 matched within $300. Hull rounds deltas to three places |
| Average hedged profit against theory: the option's price at the real volatility less the price paid | Within 3.5 standard errors over 40,000 paths, in five setups |
| Hedging error against the [Derman-Kamal](https://github.com/lballabio/QuantLib/blob/master/Examples/DiscreteHedging/DiscreteHedging.cpp) formula, for 25, 100 and 400 hedges | Within 8% |
| A hedged call against a hedged put with the same strike | Same profit on every path, within 1e-8 |
| Random numbers against the generators' published outputs | Exact |
| Monte Carlo 95% ranges, over 2,000 separate runs of each method on three options | Contain the exact price between 93% and 97% of the time, with no lean to either side |
| Monte Carlo error with four times the paths | Halves, within 5% |
| Arbitrage checks against a search of every pair and triple of strikes, on 300 noisy chains | No violation missed. Butterfly results identical |
| A chain of fair prices, and the synthetic sample | No false alarms, and all six planted mistakes found |
| CSV files with other layouts, bad rows, unclear dates or no usable data | Read correctly, or refused with a reason |
| Share links | Round-trip exactly. Damaged or out-of-range links are refused |
| Browser tests at desktop and phone sizes | Pricing, edge cases, keyboard use, accessibility, offline use and updating to a new version |

Every push runs all of these. The app is published only if they pass, and the browser tests then run again on the live site.

## Limitations

- Share prices are assumed to move smoothly with fixed volatility. Real prices jump, and real volatility changes.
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

## Run it yourself

You need [Node.js](https://nodejs.org) 22.12 or newer and [Rust](https://rustup.rs). The right Rust version installs itself on first use.

```sh
npm ci
npm run dev          # build the engine and start the app
npm run test:engine  # Rust tests
npm run build        # production build, needed before the next two
npm test             # WebAssembly and interface tests
npm run test:e2e     # browser tests, using your installed Chrome
```

| Folder | Contents |
|---|---|
| `engine/` | The Rust pricing engine and its tests |
| `src/engine/` | The Web Worker and the bridge to WebAssembly |
| `src/hedge/` | The hedging simulator |
| `src/strategy/` | The strategy builder, presets and share links |
| `src/pricer/` | The single option screen, including Monte Carlo |
| `src/smile/` | The CSV reader, the smile and the [synthetic sample](scripts/sample_chain.py) |
| `e2e/` | Browser tests |

## Licence

[MIT](LICENSE)
