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
- Adds sudden jumps (Merton's model), marks them on the chart, and shows why hedging cannot follow them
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

**Speed test**
- Times the Rust engine against the same calculations in TypeScript, on your own device, and reports whichever wins

**Everywhere**
- Saves a hedging result or a strategy as an image
- Explains every technical term in plain English, with the working available under "Show the maths"
- Installs as an app and works offline after the first visit

<img src="docs/screenshots/hedge-mobile.png" alt="The hedging simulator on a phone" width="220"> <img src="docs/screenshots/strategy-desktop.png" alt="The strategy builder" width="560">

<img src="docs/screenshots/jumps-desktop.png" alt="The hedging simulator with sudden jumps: the profit falls the moment the share does" width="800">

<img src="docs/screenshots/smile-desktop.png" alt="The volatility smile screen, showing its synthetic sample" width="400"> <img src="docs/screenshots/pricer-desktop.png" alt="The single option screen" width="400">

### CSV format

```csv
type,strike,days,bid,ask,underlying
call,100,30,2.40,2.50,100
put,100,30,2.10,2.20,100
```

The column order does not matter, and common names such as `dte`, `option type` and `strike price` work too. Use `expiry` with a date instead of `days` if you prefer. A date like 03/04/2027 is refused unless other rows show which number is the month. `underlying` is optional and sets the share price. The limits are 5,000 rows and 2 MB.

## The maths

Notation: share price $`S`$, strike $`K`$, years to expiry $`T`$, interest rate $`r`$ and dividend yield $`q`$ (both continuously compounded), volatility $`\sigma`$. The sign $`\eta`$ is $`+1`$ for a call and $`-1`$ for a put. $`\Phi`$ and $`\phi`$ are the standard normal distribution and density.

### European options

Under the risk-neutral measure the share follows geometric Brownian motion, and an option is worth its discounted expected payoff:

```math
dS_t = (r-q)\,S_t\,dt + \sigma S_t\,dW_t, \qquad
V = e^{-rT}\,\mathbb{E}\!\left[\max\bigl(\eta(S_T-K),\,0\bigr)\right]
```

This has the Black-Scholes-Merton solution ([bsm.rs](engine/src/bsm.rs)):

```math
V = \eta\left[S e^{-qT} \Phi(\eta d_1) - K e^{-rT} \Phi(\eta d_2)\right], \qquad
d_1 = \frac{\ln(S/K) + (r-q+\tfrac12\sigma^2)T}{\sigma\sqrt T}, \qquad
d_2 = d_1 - \sigma\sqrt T
```

$`\Phi(x)`$ is computed as $`\tfrac12\,\mathrm{erfc}(-x/\sqrt2)`$, which stays accurate far out in the lower tail, where $`1-\Phi(-x)`$ would round to zero.

### Greeks

All are exact derivatives, shown per option on one share:

| Greek | Formula | Unit on screen |
|---|---|---|
| Delta | $`\Delta = \eta e^{-qT} \Phi(\eta d_1)`$ | $ per $1 rise in the share |
| Gamma | $`\Gamma = \dfrac{e^{-qT} \phi(d_1)}{S\sigma\sqrt T}`$ | change in delta per $1 rise in the share |
| Vega | $`\nu = S e^{-qT} \phi(d_1)\sqrt T`$ | $ per 1 percentage point of volatility, $`\nu/100`$ |
| Theta | $`\Theta = -\dfrac{S e^{-qT} \phi(d_1)\,\sigma}{2\sqrt T} + \eta\left[qSe^{-qT}\Phi(\eta d_1) - rKe^{-rT}\Phi(\eta d_2)\right]`$ | $ per calendar day, $`\Theta/365`$ |
| Rho | $`\rho = \eta\,K T e^{-rT} \Phi(\eta d_2)`$ | $ per 1 percentage point of interest rate, $`\rho/100`$ |

They are tied together by the pricing equation, which is what makes hedging work:

```math
\Theta + \tfrac12\sigma^2 S^2\,\Gamma + (r-q)\,S\,\Delta = rV
```

### American options

A Cox-Ross-Rubinstein tree with $`M=1{,}000`$ steps of $`\delta = T/M`$ ([american.rs](engine/src/american.rs)):

```math
u = e^{\sigma\sqrt{\delta}}, \qquad d = \frac1u, \qquad p = \frac{e^{(r-q)\delta}-d}{u-d}
```

Working back from expiry, each node is worth the better of exercising and holding:

```math
V_{i,j} = \max\left\{\eta(S_{i,j}-K),\; e^{-r\delta}\left[p\,V_{i+1,j+1} + (1-p)\,V_{i+1,j}\right]\right\}
```

The same tree also prices the European version, whose exact value is known. Both share nearly the same discretisation error, so only their difference, never less than zero, is used (the control variate of Hull and White, 1988):

```math
V_{\text{American}} \approx V_{\text{BSM}} + \left(V^{\text{tree}}_{\text{American}} - V^{\text{tree}}_{\text{European}}\right)
```

At very low volatility $`p`$ can leave the range 0 to 1. The engine then centres the tree on the forward price, with moves of $`e^{(r-q)\delta \pm \sigma\sqrt{\delta}}`$ and $`p = 1/(1+e^{\sigma\sqrt{\delta}})`$, which is always a valid probability.

### Implied volatility

The volatility that solves $`V(\sigma) = V_{\text{market}}`$ is found by Newton's method, starting where vega peaks (Manaster and Koehler, 1982):

```math
\sigma_0 = \sqrt{\frac{2}{T}\left\lvert \ln\frac{S e^{-qT}}{K e^{-rT}} \right\rvert}, \qquad
\sigma_{k+1} = \sigma_k - \frac{V(\sigma_k) - V_{\text{market}}}{\nu(\sigma_k)}
```

Near the money $`\sigma_0`$ falls to zero, so the engine takes the larger of it and the Brenner-Subrahmanyam estimate, $`\sqrt{2\pi/T}\;V_{\text{market}}/(Se^{-qT})`$. In-the-money prices are first converted to the out-of-the-money option at the same strike by put-call parity, which keeps precision. A bracket always contains the answer, and any step that would leave it is replaced by bisection ([implied.rs](engine/src/implied.rs)).

### Strategies

For legs with $`m_i`$ shares (negative when sold), opening prices $`c_i`$ and strikes $`K_i`$, profit at expiry is

```math
\Pi(S_T) = \sum_i m_i\left[\max\bigl(\eta_i(S_T-K_i),\,0\bigr) - c_i\right]
```

with $`S_T - c_i`$ in the brackets for a leg of shares. This is a chain of straight lines that bends only at the strikes. Its extremes can only be at $`S_T=0`$, at a strike, or unlimited when the slope beyond the highest strike is not zero. So the limits and break-evens are exact, with no searching ([position.rs](engine/src/position.rs)).

### Delta hedging

The option is priced and hedged at its implied volatility $`\sigma_i`$, while the share really moves at $`\sigma_r`$. Each quarter-day step is drawn exactly, so the paths have no discretisation error ([hedge.rs](engine/src/hedge.rs)):

```math
S_{t+\delta} = S_t\,\exp\left[\left(\mu - q - \tfrac12\sigma_r^2\right)\delta + \sigma_r\sqrt{\delta}\;Z\right], \qquad Z\sim\mathcal N(0,1)
```

Holding $`m`$ options, each hedge trade resets the shares held to $`h=-m\Delta`$. Trading $`y`$ shares costs a fraction $`\kappa`$ of their value, and cash $`B`$ earns or pays interest. If the share moves by $`x = S_{t+\delta}-S_t`$ over one step, the change in value is split into

```math
\Pi_{t+\delta}-\Pi_t =
\underbrace{(m\Delta + h)\,x}_{\text{delta}}
+ \underbrace{\tfrac12 m\Gamma\,x^2}_{\text{gamma}}
+ \underbrace{m\Theta\,\delta}_{\text{theta}}
+ \underbrace{B\,(e^{r\delta}-1)}_{\text{interest}}
+ \underbrace{h\,S_{t+\delta}\,(e^{q\delta}-1)}_{\text{dividends}}
- \underbrace{\kappa\,\lvert y\rvert\,S_{t+\delta}}_{\text{costs}}
+ \varepsilon
```

The remainder $`\varepsilon`$ is always shown, never spread over the other lines.

**Where the profit comes from.** Hedge continuously and without costs, and the pricing equation cancels everything except the gap between the two volatilities:

```math
\Pi_T = \int_0^T e^{r(T-t)}\;\tfrac12\,m\,\Gamma_t S_t^2\left(\sigma_r^2 - \sigma_i^2\right)dt
```

The direction of the share has gone. A buyer gains when the share moves more than the price allowed for, but by an amount that depends on the path, because gamma is largest near the strike. When $`\mu = r`$ and trades are free, the average has a closed form, however often you hedge:

```math
\mathbb{E}[\Pi_T] = m\,e^{rT}\left[V(\sigma_r) - V(\sigma_i)\right]
```

**What hedging less often costs.** With $`\sigma_r=\sigma_i=\sigma`$ and $`n`$ evenly spaced hedges, an at-the-money hedge misses by about the following (Derman and Kamal, 1999). Four times as many trades only halve the error:

```math
\mathrm{sd}(\Pi_T) \approx \sqrt{\frac{\pi}{4}}\;\frac{\lvert m\rvert\,\nu\,\sigma}{\sqrt n}
```

On the opening example the closed form gives an average of $168.08 before costs. The 5,000 simulated paths average $148.98 after $18.21 of trading costs, so about $167.20 before them, with a standard error of $1.31.

### Sudden jumps

Merton (1976) lets the share leap as well as drift. Jumps arrive at random, $`\lambda`$ a year on average, and each multiplies the price by a lognormal factor $`J`$ with $`\mathbb{E}[J]=1+k`$ and $`\mathrm{sd}(\ln J)=\varsigma`$ ([merton.rs](engine/src/merton.rs)):

```math
\frac{dS_t}{S_{t^-}} = (\mu - q - \lambda k)\,dt + \sigma_r\,dW_t + (J-1)\,dN_t
```

The $`-\lambda k`$ keeps the average return at $`\mu`$. Given $`n`$ jumps before expiry the price is still lognormal, so a European option is a weighted sum of ordinary prices:

```math
V_{\text{Merton}} = \sum_{n=0}^{\infty} \frac{e^{-\lambda T}(\lambda T)^n}{n!}\;
V_{\text{BSM}}\!\left(S\,e^{-\lambda kT}(1+k)^n,\; \sqrt{\sigma_r^2 + \frac{n\,\varsigma^2}{T}}\right)
```

This sets the average result of a hedge when jumps are on, in place of $`V(\sigma_r)`$ above. The hedger still uses the ordinary formula, as if jumps came as a surprise. In a step with a jump, everything the share's move did gets a line of its own, so delta and gamma describe only the smooth moves.

**Why hedging breaks down.** Hedging works by trading as the share moves, and a jump leaves no moment to trade in. Below, the typical spread of results (one standard deviation) for a sold option, over 5,000 paths without trading costs:

| Hedged | Smooth moves only | With jumps |
|---|---:|---:|
| Once a week | $99.60 | $256.05 |
| Once a day | $60.28 | $245.94 |
| 4 times a day | $51.80 | $245.52 |

The setups are the *Sold high* and *Sudden jumps* stories in the app. With jumps the option is priced about right ($4.65 paid, $4.67 fair), yet the results are lopsided. With daily hedging and costs, the 3,000 paths that never jumped average +$135.27, and the 2,000 that did average −$248.47.

### Monte Carlo

The share price at expiry is drawn in one exact step, so there is no time-step error ([montecarlo.rs](engine/src/montecarlo.rs)). With $`Z\sim\mathcal N(0,1)`$, today's values of the share and of the payoff are

```math
X = S e^{-qT}\exp\left(-\tfrac12\sigma^2T + \sigma\sqrt T\,Z\right), \qquad
Y = \max\left(\eta\,(X - Ke^{-rT}),\,0\right)
```

**Plain.** The estimate is the average of $`N`$ independent draws. By the central limit theorem its 95% range is

```math
\bar Y \pm 1.96\,\frac{s_Y}{\sqrt N}, \qquad s_Y^2 = \frac{1}{N-1}\sum_{k=1}^{N}\left(Y_k-\bar Y\right)^2
```

The error falls as $`N^{-1/2}`$, so one more correct digit takes 100 times the paths. The two methods below shrink $`s_Y`$ instead.

**Antithetic pairs.** Each draw is used twice, as $`Z`$ and $`-Z`$. The payoff only ever rises or only ever falls with $`Z`$, so the two halves are negatively correlated and part of the noise cancels:

```math
\tilde Y = \tfrac12\left[Y(Z)+Y(-Z)\right], \qquad
\mathrm{Var}(\tilde Y) = \tfrac12\,\sigma_Y^2\,(1+\rho_\pm), \qquad
\rho_\pm = \mathrm{Corr}\left[Y(Z),\,Y(-Z)\right] < 0
```

Two independent draws would give $`\tfrac12\sigma_Y^2`$, so the variance shrinks by a factor of $`1/(1+\rho_\pm)`$ for the same number of payoffs. A pair counts as one sample in the standard error, because its halves are not independent.

**Control variate.** The same draws also price the share, whose true value $`\mathbb{E}[X] = Se^{-qT}`$ is known. The miss on the share corrects the option:

```math
\hat V = \bar Y - \hat\beta\left(\bar X - Se^{-qT}\right), \qquad
\hat\beta = \frac{\sum_k (X_k-\bar X)(Y_k-\bar Y)}{\sum_k (X_k-\bar X)^2}, \qquad
\mathrm{Var}(\hat V) \approx \frac{\sigma_Y^2}{N}\left(1-\rho_{XY}^2\right)
```

$`\hat\beta`$ is the least-squares slope of the option on the share. Estimating it from the same draws costs one more degree of freedom, so the standard error divides by $`N-2`$. It also adds a bias of order $`1/N`$, far below the $`N^{-1/2}`$ noise.

**Both.** The control variate is applied to the antithetic pairs $`(\tilde X,\tilde Y)`$.

These are the app's own results on its opening option (a 90-day call, $`S=100`$, $`K=105`$, $`\sigma=25\%`$, $`r=4\%`$, $`q=1\%`$) with 100,000 payoffs and seed 1. The exact price is $3.2109.

| Method | Estimate | Standard error | Variance reduction |
|---|---|---|---|
| Plain | $3.2284 | $0.0203 | 1.0× |
| Antithetic pairs | $3.1985 | $0.0173 | 1.4× |
| Control variate | $3.2109 | $0.0118 | 3.0× |
| Both | $3.2127 | $0.0041 | 25.0× |

Variance reduction is $`(\mathrm{SE}_{\text{plain}}/\mathrm{SE})^2`$: how many times more plain paths the same precision would take. Means and variances are updated one draw at a time (Welford, 1962), so nothing is stored and precision is not lost.

**Random numbers.** Uniforms come from xoshiro256++ (Blackman and Vigna, 2019), turned into normals by the Box-Muller method. In the hedging simulator every path has its own stream, seeded through SplitMix64 from the seed and path number, so any path can be replayed exactly without running the ones before it ([random.rs](engine/src/random.rs)).

### Arbitrage checks

Every check buys at the ask $`a`$ and sells at the bid $`b`$, so a failure is a trade you could place, not a wide spread. With $`D=e^{-rT}`$ and strikes $`K_1<K_2<K_3`$, calls of one expiry must satisfy ([chain.rs](engine/src/chain.rs)):

| Check | Condition |
|---|---|
| Price limits | $`a \ge \max(Se^{-qT}-KD,\,0)`$ and $`b \le Se^{-qT}`$ |
| Order | $`b(K_2) \le a(K_1)`$ |
| Vertical spread | $`b(K_1) - a(K_2) \le D\,(K_2-K_1)`$ |
| Butterfly | $`b(K_2) \le \lambda\,a(K_1) + (1-\lambda)\,a(K_3)`$ where $`\lambda = \dfrac{K_3-K_2}{K_3-K_1}`$ |
| Put-call parity | $`b_C - a_P \le Se^{-qT}-KD \le a_C - b_P`$ |

Puts have the mirror-image conditions. The butterfly check matters most for the smile. Call prices must be convex in the strike because their curvature is the discounted probability density of the share at expiry (Breeden and Litzenberger, 1978), which cannot be negative:

```math
\frac{\partial^2 C}{\partial K^2} = e^{-rT} f(K) \ge 0
```

Instead of testing every three strikes, the engine builds the lower convex hull of the asks and looks for bids above it. That one pass covers every combination. A quote that is impossible on its own is left out of the comparisons between strikes, so it does not cast doubt on its neighbours.

## Rust against TypeScript

The app's [speed test](https://gauravbohra667.github.io/options-lab/#speed) runs both versions on your device. They follow the same steps and return the same answers. These are the medians of 15 rounds on a desktop PC (AMD Ryzen 5 3600, Windows 10, Chrome 158, 24 December 2026):

| Task | Rust | TypeScript | Result |
|---|---:|---:|---|
| Price 1,000 options with the formula | 172 µs | 141 µs | TypeScript 1.2 times as fast |
| Price one American option, 1,000-step tree | 931 µs | 1.27 ms | Rust 1.4 times as fast |
| Simulate 250 hedged paths of 45 days | 11.3 ms | 11.3 ms | Too close to call |

So Rust is not a clear win here. The times for Rust include passing numbers in and out of WebAssembly. Rust also brings its own versions of functions such as exp and log, where TypeScript uses the browser's. That is a deliberate choice: the results are then the same in every browser, and native tests check the same maths that ships. Other devices and browsers will give other times.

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
| Every result quoted in the maths section above | Recalculated by the engine, and identical |
| Arbitrage checks against a search of every pair and triple of strikes, on 300 noisy chains | No violation missed. Butterfly results identical |
| A chain of fair prices, and the synthetic sample | No false alarms, and all six planted mistakes found |
| CSV files with other layouts, bad rows, unclear dates or no usable data | Read correctly, or refused with a reason |
| Share links | Round-trip exactly. Damaged or out-of-range links are refused |
| Browser tests at desktop and phone sizes | Pricing, edge cases, keyboard use, accessibility, offline use and updating to a new version |

Every push runs all of these. The app is published only if they pass, and the browser tests then run again on the live site.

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
| `src/speed/` | The TypeScript version and the speed test |
| `src/summary/` | The downloadable images |
| `e2e/` | Browser tests |

## Licence

[MIT](LICENSE). The typefaces are [Source Sans 3](https://github.com/adobe-fonts/source-sans) and [VT323](https://fonts.google.com/specimen/VT323), both under the SIL Open Font License.
