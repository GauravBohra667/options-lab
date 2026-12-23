# Options Lab

**[Open the live app](https://gauravbohra667.github.io/options-lab/)** (no install or sign-up)

Build option strategies, see what they could make or lose, and price single options, right in your browser. Free, private and usable offline.

![A vertical spread in Options Lab, with its limits, what-if sliders and profit chart](docs/screenshots/strategy-desktop.png)

> **For education, not financial advice.** Results come from simplified models, not live market data.

## What it does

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

**Everywhere**
- Explains every technical term in plain English, with the working available under "Show the maths"
- Installs as an app and works offline after the first visit

Next: a delta hedging simulator, then Monte Carlo pricing and the volatility smile.

<img src="docs/screenshots/strategy-mobile.png" alt="Options Lab on a phone" width="260"> <img src="docs/screenshots/pricer-desktop.png" alt="The single option screen" width="500">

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
| Share links | Round-trip exactly. Damaged or out-of-range links are refused |
| Browser tests at desktop and phone sizes | Pricing, edge cases, keyboard use, accessibility, offline use and updating to a new version |

Every push runs all of these. The app is published only if they pass, and the browser tests then run again on the live site.

## Limitations

- Share prices are assumed to move smoothly with fixed volatility. Real prices jump, and real volatility changes.
- In a strategy, all options are European and share one expiry date, so calendar spreads are not possible. Sold American options can be exercised against you early, which is not shown.
- Strategy profit ignores trading costs, tax, margin, interest on cash and dividends received on shares.
- Dividends are a continuous yield, not payments on set dates. This matters most for American calls.
- Greeks and implied volatility use the European formula, even when American is selected.
- Implied volatility is imprecise when vega is tiny. The app says so when a one-cent price change would move it by over a point.
- There is no market data. The opening example is made up.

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
| `src/strategy/` | The strategy builder, presets and share links |
| `src/pricer/` | The single option screen |
| `e2e/` | Browser tests |

## Licence

[MIT](LICENSE)
