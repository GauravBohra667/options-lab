//! American options on a binomial tree.
//!
//! The tree prices the American and the European version of the same option.
//! Both carry nearly the same discretisation error, so their difference (the
//! early exercise premium) is much more accurate than either one alone. Adding
//! it to the exact Black-Scholes-Merton price is the control variate method of
//! Hull and White (1988).

use crate::bsm::{Contract, price_unchecked};
use crate::error::EngineError;
use libm::{exp, log, pow, sqrt};

pub const MAX_STEPS: usize = 5_000;

#[derive(Clone, Copy, Debug)]
pub struct AmericanResult {
    /// Best estimate: the European price plus the early exercise premium.
    pub price: f64,
    /// Black-Scholes-Merton price of the same option without early exercise.
    pub european: f64,
    /// `price - european`, never negative.
    pub premium: f64,
    /// The raw tree values, before the control variate.
    pub tree_american: f64,
    pub tree_european: f64,
    /// True when exercising straight away is worth as much as holding.
    pub exercise_now: bool,
    /// True when the forward-centred tree replaced Cox-Ross-Rubinstein.
    pub used_forward_tree: bool,
}

struct Tree {
    up: f64,
    down: f64,
    prob_up: f64,
    forward_centred: bool,
}

impl Tree {
    /// Cox-Ross-Rubinstein, unless its up-probability would fall outside 0 to
    /// 1 (low volatility, strong drift, few steps). Then the tree is centred on
    /// the forward price instead, where the probability is always valid.
    fn new(option: &Contract, dt: f64) -> Tree {
        let jump = option.vol * sqrt(dt);
        let growth = exp((option.rate - option.dividend) * dt);
        let (up, down) = (exp(jump), exp(-jump));
        let prob_up = (growth - down) / (up - down);
        if (0.0..=1.0).contains(&prob_up) {
            return Tree {
                up,
                down,
                prob_up,
                forward_centred: false,
            };
        }
        Tree {
            up: growth * up,
            down: growth * down,
            prob_up: 1.0 / (1.0 + up),
            forward_centred: true,
        }
    }
}

pub fn price_american(option: &Contract, steps: usize) -> Result<AmericanResult, EngineError> {
    option.validate()?;
    if steps == 0 || steps > MAX_STEPS {
        return Err(EngineError::BadSteps);
    }

    let european = price_unchecked(option);
    let intrinsic = option.intrinsic();

    if option.vol * sqrt(option.time) < 1e-6 {
        let best = certain_value(option);
        return Ok(AmericanResult {
            price: best,
            european,
            premium: (best - european).max(0.0),
            tree_american: best,
            tree_european: european,
            exercise_now: intrinsic > 0.0 && best <= intrinsic,
            used_forward_tree: false,
        });
    }

    let dt = option.time / steps as f64;
    let tree = Tree::new(option, dt);
    let discount = exp(-option.rate * dt);
    let (weight_up, weight_down) = (discount * tree.prob_up, discount * (1.0 - tree.prob_up));
    let sign = option.kind.sign();
    let ratio = tree.up / tree.down;

    // Payoffs at expiry, from the lowest price to the highest.
    let mut american = Vec::with_capacity(steps + 1);
    let mut node = option.spot * pow(tree.down, steps as f64);
    for _ in 0..=steps {
        american.push((sign * (node - option.strike)).max(0.0));
        node *= ratio;
    }
    let mut europe = american.clone();

    for step in (0..steps).rev() {
        let mut node = option.spot * pow(tree.down, step as f64);
        for i in 0..=step {
            europe[i] = weight_up * europe[i + 1] + weight_down * europe[i];
            let hold = weight_up * american[i + 1] + weight_down * american[i];
            american[i] = hold.max(sign * (node - option.strike));
            node *= ratio;
        }
    }

    let (tree_american, tree_european) = (american[0], europe[0]);
    let exercise_now = intrinsic > 0.0 && tree_american <= intrinsic * (1.0 + 1e-12);
    // Tiny negative differences are rounding, not negative premiums.
    let tree_premium = (tree_american - tree_european).max(0.0);
    let price = if exercise_now {
        intrinsic.max(european)
    } else {
        (european + tree_premium).max(intrinsic)
    };

    Ok(AmericanResult {
        price,
        european,
        premium: price - european,
        tree_american,
        tree_european,
        exercise_now,
        used_forward_tree: tree.forward_centred,
    })
}

/// With no randomness the holder simply picks the best exercise moment.
/// The present value of exercising at t is `S e^(-qt) - K e^(-rt)`, up to sign,
/// which peaks at an end point or where its slope is zero.
fn certain_value(option: &Contract) -> f64 {
    let sign = option.kind.sign();
    let value_at = |t: f64| {
        sign * (option.spot * exp(-option.dividend * t) - option.strike * exp(-option.rate * t))
    };
    let mut best = value_at(0.0).max(value_at(option.time)).max(0.0);
    let ratio = option.rate * option.strike / (option.dividend * option.spot);
    if ratio.is_finite() && ratio > 0.0 && option.rate != option.dividend {
        let turning = log(ratio) / (option.rate - option.dividend);
        if turning > 0.0 && turning < option.time {
            best = best.max(value_at(turning));
        }
    }
    best
}
