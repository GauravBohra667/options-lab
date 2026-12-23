//! Black-Scholes-Merton pricing of European options with a continuous
//! dividend yield.

use crate::error::EngineError;
use crate::normal::{cdf, pdf};
use libm::{exp, log, sqrt};

pub const MAX_PRICE: f64 = 1e9;
pub const MAX_YEARS: f64 = 100.0;
pub const MAX_VOL: f64 = 10.0;

/// Below this total volatility (sigma * sqrt(t)) the outcome is treated as
/// certain. Dividing by anything smaller would amplify rounding noise.
const CERTAIN: f64 = 1e-9;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Call,
    Put,
}

impl Kind {
    pub fn sign(self) -> f64 {
        match self {
            Kind::Call => 1.0,
            Kind::Put => -1.0,
        }
    }
}

/// One option and the market it lives in.
#[derive(Clone, Copy, Debug)]
pub struct Contract {
    pub kind: Kind,
    pub spot: f64,
    pub strike: f64,
    /// Years to expiry.
    pub time: f64,
    /// Risk-free rate, continuously compounded.
    pub rate: f64,
    /// Dividend yield, continuously compounded.
    pub dividend: f64,
    /// Annual volatility.
    pub vol: f64,
}

impl Contract {
    pub fn validate(&self) -> Result<(), EngineError> {
        let all = [
            self.spot,
            self.strike,
            self.time,
            self.rate,
            self.dividend,
            self.vol,
        ];
        if all.iter().any(|x| !x.is_finite()) {
            return Err(EngineError::NotFinite);
        }
        if self.spot <= 0.0 || self.spot > MAX_PRICE {
            return Err(EngineError::BadSpot);
        }
        if self.strike <= 0.0 || self.strike > MAX_PRICE {
            return Err(EngineError::BadStrike);
        }
        if !(0.0..=MAX_YEARS).contains(&self.time) {
            return Err(EngineError::BadTime);
        }
        if !(0.0..=MAX_VOL).contains(&self.vol) {
            return Err(EngineError::BadVol);
        }
        if self.rate.abs() > 1.0 || self.dividend.abs() > 1.0 {
            return Err(EngineError::BadRate);
        }
        Ok(())
    }

    /// Spot discounted by the dividend yield.
    pub fn spot_pv(&self) -> f64 {
        self.spot * exp(-self.dividend * self.time)
    }

    /// Strike discounted by the interest rate.
    pub fn strike_pv(&self) -> f64 {
        self.strike * exp(-self.rate * self.time)
    }

    pub fn intrinsic(&self) -> f64 {
        (self.kind.sign() * (self.spot - self.strike)).max(0.0)
    }

    fn d1_d2(&self) -> (f64, f64) {
        let total_vol = self.vol * sqrt(self.time);
        let moneyness = log(self.spot / self.strike) + (self.rate - self.dividend) * self.time;
        if total_vol < CERTAIN {
            // The limit as volatility or time vanishes: certain to finish in
            // or out of the money, or balanced exactly on the strike.
            let d = if moneyness.abs() <= 1e-14 {
                0.0
            } else {
                moneyness.signum() * f64::INFINITY
            };
            return (d, d);
        }
        let d1 = moneyness / total_vol + 0.5 * total_vol;
        (d1, d1 - total_vol)
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Greeks {
    pub price: f64,
    /// Change in price per 1.00 move in spot.
    pub delta: f64,
    /// Change in delta per 1.00 move in spot. NaN where undefined: exactly at
    /// the strike with no time or volatility left.
    pub gamma: f64,
    /// Change in price per 1.00 (100 percentage points) of volatility.
    pub vega: f64,
    /// Change in price per year of passing time. NaN where gamma is.
    pub theta: f64,
    /// Change in price per 1.00 (100 percentage points) of interest rate.
    pub rho: f64,
    /// The two terms of the formula, for showing the working. Infinite when the
    /// outcome is certain.
    pub d1: f64,
    pub d2: f64,
}

pub fn price(option: &Contract) -> Result<f64, EngineError> {
    option.validate()?;
    Ok(price_unchecked(option))
}

pub(crate) fn price_unchecked(option: &Contract) -> f64 {
    let sign = option.kind.sign();
    let (d1, d2) = option.d1_d2();
    let value = sign * (option.spot_pv() * cdf(sign * d1) - option.strike_pv() * cdf(sign * d2));
    value.max(0.0)
}

pub fn greeks(option: &Contract) -> Result<Greeks, EngineError> {
    option.validate()?;
    Ok(greeks_unchecked(option))
}

pub(crate) fn greeks_unchecked(option: &Contract) -> Greeks {
    let sign = option.kind.sign();
    let (d1, d2) = option.d1_d2();
    let (spot_pv, strike_pv) = (option.spot_pv(), option.strike_pv());
    let root_time = sqrt(option.time);
    let total_vol = option.vol * root_time;
    let (n1, n2) = (cdf(sign * d1), cdf(sign * d2));

    let density = pdf(d1);

    let carry = sign * (option.dividend * spot_pv * n1 - option.rate * strike_pv * n2);
    let (gamma, theta) = if total_vol >= CERTAIN {
        (
            spot_pv * density / (option.spot * option.spot * total_vol),
            carry - spot_pv * density * option.vol / (2.0 * root_time),
        )
    } else if d1 == 0.0 {
        (f64::NAN, f64::NAN)
    } else if option.time == 0.0 {
        // Expired: the payoff is settled, so no more time can pass.
        (0.0, 0.0)
    } else {
        (0.0, carry)
    };

    Greeks {
        price: (sign * (spot_pv * n1 - strike_pv * n2)).max(0.0),
        delta: sign * exp(-option.dividend * option.time) * n1,
        gamma,
        vega: spot_pv * density * root_time,
        theta,
        rho: sign * option.time * strike_pv * n2,
        d1,
        d2,
    }
}
