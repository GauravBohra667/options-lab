# Options Lab

**[Open the live app](https://gauravbohra667.github.io/options-lab/)** (no install or sign-up)

Can you profit from an option without guessing which way the share will go? Watch one being hedged day by day, see where the profit or loss came from, then run the same trade 5,000 times.

![The hedging simulator in Options Lab: 60 possible share prices and the profit or loss each one led to](docs/screenshots/hedge-desktop.png)

> **For education, not financial advice.** Results come from simplified models, not live market data.

## What it does

- **Hedging simulator:** hedge an option with shares, watch it play out, and see the result split into delta, gamma, theta, jumps, costs and more
- **Strategies:** combine up to 6 legs, see the exact profit and loss limits, and share the position as a link
- **Single options:** European and American prices, Greeks, implied volatility and Monte Carlo
- **Volatility smile:** open a CSV of option prices, plot the smile and flag prices that cannot be right
- **Speed test:** time the Rust engine against TypeScript on your own device

Every technical term has a plain English explanation. The app runs entirely in your browser, installs like an app and works offline.

<img src="docs/screenshots/hedge-mobile.png" alt="The hedging simulator on a phone" width="220"> <img src="docs/screenshots/strategy-desktop.png" alt="The strategy builder" width="560">

<details>
<summary>CSV format for the smile screen</summary>

```csv
type,strike,days,bid,ask,underlying
call,100,30,2.40,2.50,100
put,100,30,2.10,2.20,100
```

The column order does not matter, and common names such as `dte`, `option type` and `strike price` work too. Use `expiry` with a date instead of `days` if you prefer. A date like 03/04/2027 is refused unless other rows show which number is the month. `underlying` is optional and sets the share price. The limits are 5,000 rows and 2 MB.

</details>

## The maths

European options use Black-Scholes-Merton, with $`\eta=+1`$ for a call and $`-1`$ for a put:

```math
V = \eta\left[S e^{-qT} \Phi(\eta d_1) - K e^{-rT} \Phi(\eta d_2)\right], \qquad
d_{1,2} = \frac{\ln(S/K) + (r-q\pm\tfrac12\sigma^2)T}{\sigma\sqrt T}
```

**American options** use a 1,000-step Cox-Ross-Rubinstein tree, corrected by pricing the European version on the same tree, where the exact answer is known. **Implied volatility** is solved by Newton's method, with bisection as a safety net.

**Hedging.** Hedge $`m`$ options continuously and without costs, and the share's direction cancels out. What is left depends on the gap between the volatility the share really has, $`\sigma_r`$, and the one in the option's price, $`\sigma_i`$:

```math
\Pi_T = \int_0^T e^{r(T-t)}\;\tfrac12\,m\,\Gamma_t S_t^2\left(\sigma_r^2 - \sigma_i^2\right)dt
```

If the share's average return equals the interest rate and trades are free, the average profit has an exact answer, however often you hedge:

```math
\mathbb{E}[\Pi_T] = m\,e^{rT}\left[V(\sigma_r) - V(\sigma_i)\right]
```

On the opening example that gives $168.08. The 5,000 simulated paths average $167.20 before trading costs, with a standard error of $1.31.

**Jumps.** In the app's examples, hedging four times a day instead of weekly cuts the typical spread of results from $99.60 to $51.80 when the share moves smoothly. With sudden jumps (Merton, 1976) it only falls from $256.05 to $245.52, because a jump leaves no moment to trade in. The option is still priced about right, but the results are lopsided: with daily hedging and costs, paths that never jump average +$135.27 and paths that do average −$248.47.

**Monte Carlo.** The plain estimate has a standard error of $`s_Y/\sqrt N`$, so halving it takes four times the paths. Pairing each random draw with its opposite, and correcting by the known share price, gets there far sooner. With 100,000 payoffs on a 90-day call:

| Method | Estimate | Standard error | Variance reduction |
|---|---|---|---|
| Plain | $3.2284 | $0.0203 | 1.0× |
| Antithetic pairs | $3.1985 | $0.0173 | 1.4× |
| Control variate | $3.2109 | $0.0118 | 3.0× |
| Both | $3.2127 | $0.0041 | 25.0× |

The exact price is $3.2109.

**[All the maths](docs/maths.md)** covers the Greeks, American options, implied volatility, the hedging breakdown and the arbitrage checks.

## How it was tested

- Prices match published examples from Hull, Haug and others, and 270 values from a separate 60-digit calculation
- Hull's 20-week delta hedging example is reproduced, and simulated hedging profits match theory with and without jumps
- Profit limits and break-evens match a brute-force search on 2,000 random positions
- The arbitrage checks miss nothing that a search of every pair and triple of strikes finds, on 300 noisy chains
- Monte Carlo's 95% ranges contain the exact price 93% to 97% of the time
- Browser tests cover desktop and phone sizes, accessibility, offline use and updates

Every push runs all of these, and the app is published only if they pass. **[Every check and its tolerance](docs/testing.md)** is listed, along with the speed results: Rust wins one task, TypeScript wins another, and the third is a tie.

## Limitations

- Volatility stays fixed, and jumps arrive at a steady average pace. Real markets do neither
- Hedging assumes you can sell short freely and borrow and lend at one interest rate. Tax and margin are ignored
- Options in a strategy are European and share one expiry date
- There is no live market data. The examples and the sample chain are made up
- **[The full list](docs/testing.md#limitations)** covers dividends, American options and more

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

## Licence

[MIT](LICENSE). The typefaces are [Source Sans 3](https://github.com/adobe-fonts/source-sans) and [VT323](https://fonts.google.com/specimen/VT323), both under the SIL Open Font License.
