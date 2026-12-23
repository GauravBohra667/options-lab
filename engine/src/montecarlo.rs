//! Prices a European option by simulation, with two ways to reduce the noise.
//!
//! * Antithetic: every random draw is used twice, once with its sign flipped,
//!   so a lucky high price is always paired with an unlucky low one.
//! * Control variate: the same draws also price the share, whose true value is
//!   known. The miss on the share is used to correct the option.
//!
//! "Paths" always counts payoffs, so all four combinations do equal work.

use crate::bsm::Contract;
use crate::error::EngineError;
use crate::random::Random;
use libm::{exp, sqrt};

pub const MAX_PATHS: usize = 10_000_000;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Estimate {
    pub price: f64,
    pub standard_error: f64,
}

/// Every method after the same number of paths.
#[derive(Clone, Copy, Debug)]
pub struct Checkpoint {
    pub plain: Estimate,
    pub antithetic: Estimate,
    pub control: Estimate,
    pub both: Estimate,
}

/// Running means and spreads of the option's payoff (y) and the share (x),
/// updated one sample at a time (Welford, 1962) so nothing is stored.
#[derive(Default)]
struct Sample {
    count: f64,
    mean_x: f64,
    mean_y: f64,
    xx: f64,
    xy: f64,
    yy: f64,
}

impl Sample {
    fn add(&mut self, (x, y): (f64, f64)) {
        self.count += 1.0;
        let (dx, dy) = (x - self.mean_x, y - self.mean_y);
        self.mean_x += dx / self.count;
        self.mean_y += dy / self.count;
        self.xx += dx * (x - self.mean_x);
        self.xy += dx * (y - self.mean_y);
        self.yy += dy * (y - self.mean_y);
    }

    fn mean(&self) -> Estimate {
        Estimate {
            price: self.mean_y,
            standard_error: sqrt(self.yy / (self.count - 1.0) / self.count),
        }
    }

    /// Corrects the mean by how far the share missed its known value. The
    /// slope comes from the same sample, which costs one degree of freedom.
    fn corrected(&self, known: f64) -> Estimate {
        let slope = if self.xx > 0.0 {
            self.xy / self.xx
        } else {
            0.0
        };
        let left = (self.yy - slope * self.xy).max(0.0);
        Estimate {
            price: self.mean_y - slope * (self.mean_x - known),
            standard_error: sqrt(left / (self.count - 2.0) / self.count),
        }
    }
}

/// Runs up to the last checkpoint, reporting on the way. Checkpoints are path
/// counts: even, increasing, and at least 6 so every spread can be measured.
pub fn simulate(
    option: &Contract,
    seed: u64,
    checkpoints: &[usize],
) -> Result<Vec<Checkpoint>, EngineError> {
    option.validate()?;
    let increasing = checkpoints.windows(2).all(|pair| pair[0] < pair[1]);
    let fits = |&n: &usize| n % 2 == 0 && (6..=MAX_PATHS).contains(&n);
    if checkpoints.is_empty() || !increasing || !checkpoints.iter().all(fits) {
        return Err(EngineError::BadPaths);
    }

    let discount = exp(-option.rate * option.time);
    let known = option.spot_pv();
    let centre = known * exp(-0.5 * option.vol * option.vol * option.time);
    let swing = option.vol * sqrt(option.time);
    let strike = option.strike * discount;
    let sign = option.kind.sign();
    // Today's value of the share and of the option, for one random draw.
    let draw = |z: f64| {
        let share = centre * exp(swing * z);
        (share, (sign * (share - strike)).max(0.0))
    };

    let (mut one, mut two) = (Random::new(seed, 0), Random::new(seed, 1));
    let (mut singles, mut pairs) = (Sample::default(), Sample::default());
    let mut done = 0;
    Ok(checkpoints
        .iter()
        .map(|&paths| {
            for _ in done..paths {
                singles.add(draw(one.normal()));
            }
            for _ in done / 2..paths / 2 {
                let z = two.normal();
                let (up, down) = (draw(z), draw(-z));
                pairs.add((0.5 * (up.0 + down.0), 0.5 * (up.1 + down.1)));
            }
            done = paths;
            Checkpoint {
                plain: singles.mean(),
                antithetic: pairs.mean(),
                control: singles.corrected(known),
                both: pairs.corrected(known),
            }
        })
        .collect())
}
