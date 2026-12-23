//! Implied volatility: the volatility at which Black-Scholes-Merton gives the
//! market price.

use crate::bsm::{Contract, Kind, MAX_VOL, greeks, price_unchecked};
use crate::error::EngineError;
use libm::{fabs, log, sqrt};

const MAX_ITERATIONS: u32 = 200;

#[derive(Clone, Copy, Debug)]
pub struct ImpliedVol {
    pub vol: f64,
    /// Newton steps accepted.
    pub newton_steps: u32,
    /// Bisection steps, used whenever a Newton step was not trustworthy.
    pub bisection_steps: u32,
    /// Model price at the answer minus the market price.
    pub residual: f64,
    /// Vega at the answer, per 1.00 of volatility. When it is small, a tiny
    /// price change moves the implied volatility a lot.
    pub vega: f64,
}

/// `option.vol` is ignored.
pub fn implied_vol(option: &Contract, market_price: f64) -> Result<ImpliedVol, EngineError> {
    let option = Contract {
        vol: 0.0,
        ..*option
    };
    option.validate()?;
    if !market_price.is_finite() {
        return Err(EngineError::NotFinite);
    }
    if market_price <= 0.0 {
        return Err(EngineError::BadPrice);
    }
    if option.time == 0.0 {
        return Err(EngineError::Expired);
    }

    let (spot_pv, strike_pv) = (option.spot_pv(), option.strike_pv());
    let floor = (option.kind.sign() * (spot_pv - strike_pv)).max(0.0);
    let ceiling = match option.kind {
        Kind::Call => spot_pv,
        Kind::Put => strike_pv,
    };
    // Subtracting the floor loses digits in proportion to the larger terms.
    let noise = 8.0 * f64::EPSILON * spot_pv.max(strike_pv);
    if market_price < floor - noise {
        return Err(EngineError::PriceTooLow);
    }
    if market_price >= ceiling {
        return Err(EngineError::PriceTooHigh);
    }

    // Put-call parity turns an in-the-money option into the out-of-the-money
    // one at the same strike. Same volatility, but its price is all time value.
    let target = market_price - floor;
    if target <= noise {
        return Err(EngineError::NoTimeValue);
    }
    let otm = Contract {
        kind: if spot_pv > strike_pv {
            Kind::Put
        } else {
            Kind::Call
        },
        ..option
    };
    let price_at = |vol: f64| price_unchecked(&Contract { vol, ..otm });
    if price_at(MAX_VOL) < target {
        return Err(EngineError::VolAboveLimit);
    }

    // Vega peaks at this volatility, a safe start for Newton's method
    // (Manaster and Koehler, 1982). At the money it is zero, so fall back to
    // the Brenner-Subrahmanyam approximation.
    let moneyness = log(spot_pv / strike_pv);
    let peak = sqrt(2.0 * fabs(moneyness) / option.time);
    let near_money = target / spot_pv * sqrt(core::f64::consts::TAU / option.time);
    let mut vol = peak.max(near_money).clamp(1e-4, MAX_VOL);

    let (mut low, mut high) = (0.0_f64, MAX_VOL);
    let (mut newton_steps, mut bisection_steps) = (0, 0);

    for _ in 0..MAX_ITERATIONS {
        let point = greeks(&Contract { vol, ..otm })?;
        let error = point.price - target;
        if error == 0.0 {
            break;
        }
        if error > 0.0 {
            high = vol;
        } else {
            low = vol;
        }

        let newton = vol - error / point.vega;
        let next = if newton.is_finite() && newton > low && newton < high {
            newton_steps += 1;
            newton
        } else {
            bisection_steps += 1;
            0.5 * (low + high)
        };
        let moved = fabs(next - vol);
        vol = next;
        if moved <= 1e-14 * vol.max(1e-2) || high - low <= 1e-15 {
            break;
        }
    }

    let answer = Contract { vol, ..option };
    let point = greeks(&answer)?;
    Ok(ImpliedVol {
        vol,
        newton_steps,
        bisection_steps,
        residual: point.price - market_price,
        vega: point.vega,
    })
}
