//! Merton's jump-diffusion model (1976): a share that moves smoothly most of
//! the time, and now and then leaps to a new price in an instant.

use crate::bsm::{Contract, price_unchecked};
use crate::error::EngineError;
use libm::{exp, lgamma, log, sqrt};

pub const MAX_JUMP_RATE: f64 = 100.0;
/// The most jumps to expect before expiry, on average.
pub const MAX_EXPECTED_JUMPS: f64 = 100.0;

/// How often the share jumps, and how far. Each jump multiplies the price by a
/// lognormal factor.
#[derive(Clone, Copy, Debug, Default)]
pub struct Jumps {
    /// Average number of jumps a year.
    pub rate: f64,
    /// Average size, as a fraction of the price. -0.1 is a fall of 10%.
    pub mean: f64,
    /// Standard deviation of the logarithm of the jump factor.
    pub spread: f64,
}

impl Jumps {
    pub fn validate(&self, time: f64) -> Result<(), EngineError> {
        if [self.rate, self.mean, self.spread]
            .iter()
            .any(|x| !x.is_finite())
        {
            return Err(EngineError::NotFinite);
        }
        let fits = (0.0..=MAX_JUMP_RATE).contains(&self.rate)
            && self.rate * time <= MAX_EXPECTED_JUMPS
            && (-0.95..=1.0).contains(&self.mean)
            && (0.0..=1.0).contains(&self.spread);
        if fits {
            Ok(())
        } else {
            Err(EngineError::BadJumps)
        }
    }

    /// Mean of the logarithm of the jump factor.
    pub fn log_mean(&self) -> f64 {
        log(1.0 + self.mean) - 0.5 * self.spread * self.spread
    }

    /// The smooth part must drift by this much less a year, so that jumps do
    /// not change the share's average return.
    pub fn drag(&self) -> f64 {
        self.rate * self.mean
    }

    /// Volatility from the smooth moves and the jumps together.
    pub fn total_vol(&self, vol: f64) -> f64 {
        let m = self.log_mean();
        sqrt(vol * vol + self.rate * (m * m + self.spread * self.spread))
    }
}

/// Price of a European option when `option.vol` is the volatility between
/// jumps. Merton's series: given the number of jumps, the price at expiry is
/// lognormal, so each term is a Black-Scholes-Merton price.
///
/// Like Merton, this assumes that jump risk earns no reward.
pub fn price_with_jumps(option: &Contract, jumps: &Jumps) -> Result<f64, EngineError> {
    option.validate()?;
    jumps.validate(option.time)?;
    let expected = jumps.rate * option.time;
    if expected == 0.0 {
        return Ok(price_unchecked(option));
    }
    // Call terms grow with the jump size, which shifts the weight to larger
    // counts. The limit is 12 standard deviations past the larger average.
    let centre = expected * (1.0 + jumps.mean).max(1.0);
    let terms = (centre + 12.0 * sqrt(centre) + 25.0) as u32;
    let drag = exp(-jumps.drag() * option.time);
    let mut sum = 0.0;
    for n in 0..=terms {
        let n = f64::from(n);
        let chance = exp(n * log(expected) - expected - lgamma(n + 1.0));
        let spread = n * jumps.spread * jumps.spread;
        sum += chance
            * price_unchecked(&Contract {
                spot: option.spot * drag * exp(n * log(1.0 + jumps.mean)),
                vol: sqrt(option.vol * option.vol + spread / option.time),
                ..*option
            });
    }
    Ok(sum)
}
