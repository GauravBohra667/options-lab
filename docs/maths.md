# The maths in full

[Back to the README](../README.md)

Every formula the engine uses, with links to the code. Tests recalculate every result quoted here.

Notation: share price $`S`$, strike $`K`$, years to expiry $`T`$, interest rate $`r`$ and dividend yield $`q`$ (both continuously compounded), volatility $`\sigma`$. The sign $`\eta`$ is $`+1`$ for a call and $`-1`$ for a put. $`\Phi`$ and $`\phi`$ are the standard normal distribution and density.

## European options

<img src="screenshots/pricer-desktop.png" alt="The single option screen" width="700">

Under the risk-neutral measure the share follows geometric Brownian motion, and an option is worth its discounted expected payoff:

```math
dS_t = (r-q)\,S_t\,dt + \sigma S_t\,dW_t, \qquad
V = e^{-rT}\,\mathbb{E}\!\left[\max\bigl(\eta(S_T-K),\,0\bigr)\right]
```

This has the Black-Scholes-Merton solution ([bsm.rs](../engine/src/bsm.rs)):

```math
V = \eta\left[S e^{-qT} \Phi(\eta d_1) - K e^{-rT} \Phi(\eta d_2)\right], \qquad
d_1 = \frac{\ln(S/K) + (r-q+\tfrac12\sigma^2)T}{\sigma\sqrt T}, \qquad
d_2 = d_1 - \sigma\sqrt T
```

$`\Phi(x)`$ is computed as $`\tfrac12\,\mathrm{erfc}(-x/\sqrt2)`$, which stays accurate far out in the lower tail, where $`1-\Phi(-x)`$ would round to zero.

## Greeks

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

## American options

A Cox-Ross-Rubinstein tree with $`M=1{,}000`$ steps of $`\delta = T/M`$ ([american.rs](../engine/src/american.rs)):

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

## Implied volatility

The volatility that solves $`V(\sigma) = V_{\text{market}}`$ is found by Newton's method, starting where vega peaks (Manaster and Koehler, 1982):

```math
\sigma_0 = \sqrt{\frac{2}{T}\left\lvert \ln\frac{S e^{-qT}}{K e^{-rT}} \right\rvert}, \qquad
\sigma_{k+1} = \sigma_k - \frac{V(\sigma_k) - V_{\text{market}}}{\nu(\sigma_k)}
```

Near the money $`\sigma_0`$ falls to zero, so the engine takes the larger of it and the Brenner-Subrahmanyam estimate, $`\sqrt{2\pi/T}\;V_{\text{market}}/(Se^{-qT})`$. In-the-money prices are first converted to the out-of-the-money option at the same strike by put-call parity, which keeps precision. A bracket always contains the answer, and any step that would leave it is replaced by bisection ([implied.rs](../engine/src/implied.rs)).

## Strategies

For legs with $`m_i`$ shares (negative when sold), opening prices $`c_i`$ and strikes $`K_i`$, profit at expiry is

```math
\Pi(S_T) = \sum_i m_i\left[\max\bigl(\eta_i(S_T-K_i),\,0\bigr) - c_i\right]
```

with $`S_T - c_i`$ in the brackets for a leg of shares. This is a chain of straight lines that bends only at the strikes. Its extremes can only be at $`S_T=0`$, at a strike, or unlimited when the slope beyond the highest strike is not zero. So the limits and break-evens are exact, with no searching ([position.rs](../engine/src/position.rs)).

## Delta hedging

The option is priced and hedged at its implied volatility $`\sigma_i`$, while the share really moves at $`\sigma_r`$. Each quarter-day step is drawn exactly, so the paths have no discretisation error ([hedge.rs](../engine/src/hedge.rs)):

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

## Sudden jumps

<img src="screenshots/jumps-desktop.png" alt="The hedging simulator with sudden jumps: the profit falls the moment the share does" width="700">

Merton (1976) lets the share leap as well as drift. Jumps arrive at random, $`\lambda`$ a year on average, and each multiplies the price by a lognormal factor $`J`$ with $`\mathbb{E}[J]=1+k`$ and $`\mathrm{sd}(\ln J)=\varsigma`$ ([merton.rs](../engine/src/merton.rs)):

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

## Monte Carlo

The share price at expiry is drawn in one exact step, so there is no time-step error ([montecarlo.rs](../engine/src/montecarlo.rs)). With $`Z\sim\mathcal N(0,1)`$, today's values of the share and of the payoff are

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

**Random numbers.** Uniforms come from xoshiro256++ (Blackman and Vigna, 2019), turned into normals by the Box-Muller method. In the hedging simulator every path has its own stream, seeded through SplitMix64 from the seed and path number, so any path can be replayed exactly without running the ones before it ([random.rs](../engine/src/random.rs)).

## Arbitrage checks

<img src="screenshots/smile-desktop.png" alt="The volatility smile screen, showing its synthetic sample" width="700">

Every check buys at the ask $`a`$ and sells at the bid $`b`$, so a failure is a trade you could place, not a wide spread. With $`D=e^{-rT}`$ and strikes $`K_1<K_2<K_3`$, calls of one expiry must satisfy ([chain.rs](../engine/src/chain.rs)):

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
