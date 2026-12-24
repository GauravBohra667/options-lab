//! Delta hedging: hold one option, offset it with shares, and see what is left.
//!
//! The option is priced and hedged at its implied volatility throughout, while
//! the share really moves at `realised`. Cash earns or pays the interest rate.
//! The option trades at its model price; only share trades have a cost. The
//! share can also jump (Merton, 1976), which the hedger's formula ignores.

use crate::bsm::{Contract, Greeks, MAX_VOL, greeks_unchecked, price_unchecked};
use crate::error::EngineError;
use crate::merton::Jumps;
use crate::random::Random;
use libm::{exp, log, sqrt};

pub const MAX_HEDGE_STEPS: usize = 5000;

/// Jumps draw from their own random stream, so adding them to a path leaves its
/// smooth moves exactly as they were.
const JUMP_STREAM: u64 = 0x6a75_6d70;

#[derive(Clone, Copy, Debug)]
pub struct Hedge {
    /// `spot` is the opening share price and `vol` the implied volatility.
    pub option: Contract,
    /// Shares the options cover. Negative when the options were sold.
    pub quantity: f64,
    /// How much the share really moves, between any jumps.
    pub realised: f64,
    pub jumps: Jumps,
    /// The share's average yearly return, dividends included.
    pub drift: f64,
    /// Equal time steps to expiry.
    pub steps: usize,
    /// Steps between hedge trades. 0 never hedges. `steps` or more hedges only
    /// at the start.
    pub hedge_every: usize,
    /// Cost of a share trade, as a fraction of its value.
    pub cost: f64,
}

/// Where the share is after one step, and how many times it jumped on the way.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Tick {
    pub spot: f64,
    pub jumps: u32,
}

impl From<f64> for Tick {
    fn from(spot: f64) -> Self {
        Tick { spot, jumps: 0 }
    }
}

/// Where the profit came from so far, in dollars. The parts add up to `profit`.
#[derive(Clone, Copy, Debug, Default)]
pub struct Moment {
    pub spot: f64,
    /// Shares held as the hedge. Negative when sold short.
    pub shares: f64,
    pub profit: f64,
    /// Share moves times the option's delta, and times the hedge. They cancel
    /// exactly right after a hedge trade, and drift apart until the next one.
    pub option_delta: f64,
    pub hedge_delta: f64,
    pub gamma: f64,
    pub theta: f64,
    /// All that the share's move did in steps containing a jump. Those steps
    /// add nothing to delta, gamma or the remainder.
    pub jump: f64,
    /// Jumps so far.
    pub jumps: u32,
    pub interest: f64,
    pub dividends: f64,
    /// Zero or negative.
    pub costs: f64,
    /// Everything the parts above miss, such as the change in gamma itself
    /// during a large move.
    pub remainder: f64,
}

#[derive(Clone, Copy, Debug)]
pub struct Outcome {
    pub last: Moment,
    /// Share trades, including the first hedge and closing it at expiry.
    pub trades: usize,
    /// The volatility this path actually showed.
    pub realised: f64,
}

impl Hedge {
    pub fn validate(&self) -> Result<(), EngineError> {
        self.option.validate()?;
        let all = [self.quantity, self.realised, self.drift, self.cost];
        if all.iter().any(|x| !x.is_finite()) {
            return Err(EngineError::NotFinite);
        }
        if self.option.time == 0.0 {
            return Err(EngineError::BadTime);
        }
        if self.quantity == 0.0 || self.quantity.abs() > 1e12 {
            return Err(EngineError::BadQuantity);
        }
        if !(0.0..=MAX_VOL).contains(&self.realised) {
            return Err(EngineError::BadVol);
        }
        if self.drift.abs() > 1.0 {
            return Err(EngineError::BadRate);
        }
        if !(1..=MAX_HEDGE_STEPS).contains(&self.steps) {
            return Err(EngineError::BadSteps);
        }
        if !(0.0..=1.0).contains(&self.cost) {
            return Err(EngineError::BadCost);
        }
        self.jumps.validate(self.option.time)
    }

    /// Random share prices, one per step, not counting the opening price.
    /// Exact for any step size, because the logarithm of the price is normal.
    pub fn prices(&self, seed: u64, path: u64) -> impl Iterator<Item = Tick> + use<> {
        let step = self.option.time / self.steps as f64;
        let variance = self.realised * self.realised;
        let trend = (self.drift - self.option.dividend - self.jumps.drag() - 0.5 * variance) * step;
        let swing = self.realised * sqrt(step);
        let mut random = Random::new(seed, path);
        let mut spot = self.option.spot;

        let jumps = self.jumps;
        let (size, spread) = (jumps.log_mean(), jumps.spread);
        let mut leaps = Random::new(seed ^ JUMP_STREAM, path);
        // Counted in average waits. Without jumps the first never arrives.
        let pace = jumps.rate * step;
        let mut next = if pace > 0.0 {
            leaps.wait()
        } else {
            f64::INFINITY
        };
        (1..=self.steps).map(move |i| {
            let mut change = trend + swing * random.normal();
            let mut count = 0;
            while next <= pace * i as f64 {
                change += size + spread * leaps.normal();
                count += 1;
                next += leaps.wait();
            }
            spot *= exp(change);
            Tick { spot, jumps: count }
        })
    }

    /// Runs the hedge along the given prices, one per step, calling `record`
    /// at the start and after every step.
    pub fn run(
        &self,
        prices: impl Iterator<Item = impl Into<Tick>>,
        mut record: impl FnMut(&Moment),
    ) -> Outcome {
        let step = self.option.time / self.steps as f64;
        let growth = exp(self.option.rate * step) - 1.0;
        let payout = exp(self.option.dividend * step) - 1.0;
        let target = |g: &Greeks| -self.quantity * g.delta;

        let mut now = greeks_unchecked(&self.option);
        let mut at = Moment {
            spot: self.option.spot,
            shares: if self.hedge_every == 0 {
                0.0
            } else {
                target(&now)
            },
            ..Moment::default()
        };
        let mut trades = usize::from(at.shares != 0.0);
        let mut squares = 0.0;
        at.costs = -self.cost * (at.shares * at.spot).abs();
        at.profit = at.costs;
        let mut cash = at.costs - self.quantity * now.price - at.shares * at.spot;
        record(&at);

        for (i, tick) in (1..=self.steps).zip(prices) {
            let Tick { spot, jumps } = tick.into();
            let change = spot - at.spot;
            let log_change = log(spot / at.spot);
            squares += log_change * log_change;

            // What the Greeks at the start of the step say should happen.
            if jumps == 0 {
                at.option_delta += self.quantity * now.delta * change;
                at.hedge_delta += at.shares * change;
                at.gamma += or_zero(0.5 * self.quantity * now.gamma * change * change);
            }
            at.jumps += jumps;
            at.theta += or_zero(self.quantity * now.theta * step);
            let interest = cash * growth;
            let dividends = at.shares * spot * payout;
            at.interest += interest;
            at.dividends += dividends;
            at.spot = spot;

            let is_last = i == self.steps;
            let option = Contract {
                spot,
                time: if is_last {
                    0.0
                } else {
                    self.option.time - step * i as f64
                },
                ..self.option
            };
            let mut trade = 0.0;
            let value = if is_last {
                trade = -at.shares;
                price_unchecked(&option)
            } else {
                now = greeks_unchecked(&option);
                if self.hedge_every > 0 && i % self.hedge_every == 0 {
                    trade = target(&now) - at.shares;
                }
                now.price
            };
            let cost = self.cost * (trade * spot).abs();
            trades += usize::from(trade != 0.0);
            at.costs -= cost;
            at.shares = if is_last { 0.0 } else { at.shares + trade };
            cash += interest + dividends - trade * spot - cost;

            at.profit = self.quantity * value + at.shares * spot + cash;
            let explained = at.jump
                + at.option_delta
                + at.hedge_delta
                + at.gamma
                + at.theta
                + at.interest
                + at.dividends
                + at.costs;
            let missing = at.profit - explained;
            if jumps == 0 {
                at.remainder = missing;
            } else {
                at.jump += missing - at.remainder;
            }
            record(&at);
        }
        Outcome {
            last: at,
            trades,
            realised: sqrt(squares / self.option.time),
        }
    }

    /// Runs one random path. Nothing is recorded on the way.
    pub fn outcome(&self, seed: u64, path: u64) -> Outcome {
        self.run(self.prices(seed, path), |_| {})
    }
}

/// Gamma and theta do not exist exactly on the strike with no volatility. The
/// remainder then accounts for the whole move.
fn or_zero(value: f64) -> f64 {
    if value.is_finite() { value } else { 0.0 }
}
