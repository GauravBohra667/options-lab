//! Positions made of several option and share legs with one expiry date.

use crate::bsm::{Contract, Greeks, Kind, MAX_PRICE, MAX_VOL, greeks, price_unchecked};
use crate::error::EngineError;

pub const MAX_LEGS: usize = 6;
const MAX_QUANTITY: f64 = 1e6;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Instrument {
    Option(Kind),
    Stock,
}

#[derive(Clone, Copy, Debug)]
pub struct Leg {
    pub instrument: Instrument,
    /// Contracts, or single shares for stock. Negative when sold.
    pub quantity: f64,
    /// Ignored for stock, as is `vol`.
    pub strike: f64,
    pub vol: f64,
    /// Price per share when the leg was opened. `None` uses the model price.
    pub entry: Option<f64>,
}

#[derive(Clone, Debug)]
pub struct Position {
    pub legs: Vec<Leg>,
    /// The market when the position was opened.
    pub spot: f64,
    pub time: f64,
    pub rate: f64,
    pub dividend: f64,
    /// Shares per option contract. Does not apply to stock legs.
    pub multiplier: f64,
}

/// A market to value the position in.
#[derive(Clone, Copy, Debug)]
pub struct Scenario {
    pub spot: f64,
    pub time: f64,
    /// Added to every leg's volatility, which never goes below zero.
    pub vol_shift: f64,
}

#[derive(Clone, Debug)]
pub struct Summary {
    /// Price per share at which each leg was opened.
    pub entries: Vec<f64>,
    /// Cash paid to open. Negative when cash is received.
    pub cost: f64,
    /// Highest and lowest profit at expiry. Infinite when unlimited.
    pub max_profit: f64,
    pub min_profit: f64,
    /// Share prices at expiry where profit is zero, in order.
    pub break_evens: Vec<f64>,
    /// Ranges of share prices at expiry that make a profit, in order. The last
    /// may end at infinity.
    pub profit_ranges: Vec<(f64, f64)>,
}

#[derive(Clone, Debug)]
pub struct Valuation {
    /// Price per share of each leg in the scenario.
    pub leg_values: Vec<f64>,
    /// Profit and Greeks of the whole position, as raw derivatives.
    pub profit: f64,
    pub greeks: Greeks,
}

impl Position {
    /// Checks every input, and returns the price each leg was opened at.
    pub fn entries(&self) -> Result<Vec<f64>, EngineError> {
        if self.legs.is_empty() || self.legs.len() > MAX_LEGS {
            return Err(EngineError::BadLegs);
        }
        if !(self.multiplier > 0.0 && self.multiplier <= MAX_QUANTITY) {
            return Err(EngineError::BadQuantity);
        }
        let opened = Scenario {
            spot: self.spot,
            time: self.time,
            vol_shift: 0.0,
        };
        self.legs
            .iter()
            .map(|leg| {
                if !(leg.quantity.abs() > 0.0 && leg.quantity.abs() <= MAX_QUANTITY) {
                    return Err(EngineError::BadQuantity);
                }
                self.contract(leg, &opened).validate()?;
                match leg.entry {
                    None => Ok(self.leg_value(leg, &opened)),
                    Some(paid) if (0.0..=MAX_PRICE).contains(&paid) => Ok(paid),
                    Some(_) => Err(EngineError::BadPrice),
                }
            })
            .collect()
    }

    /// Shares that a leg controls, negative when sold.
    fn shares(&self, leg: &Leg) -> f64 {
        match leg.instrument {
            Instrument::Option(_) => leg.quantity * self.multiplier,
            Instrument::Stock => leg.quantity,
        }
    }

    /// The option in a leg. For stock, a stand-in used to check the market inputs.
    fn contract(&self, leg: &Leg, scenario: &Scenario) -> Contract {
        let (kind, strike, vol) = match leg.instrument {
            Instrument::Option(kind) => (
                kind,
                leg.strike,
                if leg.vol.is_finite() && (0.0..=MAX_VOL).contains(&leg.vol) {
                    (leg.vol + scenario.vol_shift).clamp(0.0, MAX_VOL)
                } else {
                    leg.vol
                },
            ),
            Instrument::Stock => (Kind::Call, 1.0, 0.0),
        };
        Contract {
            kind,
            spot: scenario.spot,
            strike,
            time: scenario.time,
            rate: self.rate,
            dividend: self.dividend,
            vol,
        }
    }

    fn leg_value(&self, leg: &Leg, scenario: &Scenario) -> f64 {
        match leg.instrument {
            Instrument::Option(_) => price_unchecked(&self.contract(leg, scenario)),
            Instrument::Stock => scenario.spot,
        }
    }

    fn profit_at(&self, entries: &[f64], scenario: &Scenario) -> f64 {
        self.legs
            .iter()
            .zip(entries)
            .map(|(leg, entry)| self.shares(leg) * (self.leg_value(leg, scenario) - entry))
            .sum()
    }

    fn check_scenario(&self, scenario: &Scenario) -> Result<(), EngineError> {
        if !scenario.vol_shift.is_finite() {
            return Err(EngineError::NotFinite);
        }
        self.contract(&self.legs[0], scenario).validate()
    }

    /// Profit for every combination of time and share price, one time after another.
    pub fn profit_grid(
        &self,
        times: &[f64],
        spots: &[f64],
        vol_shift: f64,
        out: &mut [f64],
    ) -> Result<(), EngineError> {
        let entries = self.entries()?;
        let cells = times
            .iter()
            .flat_map(|&time| spots.iter().map(move |&spot| (time, spot)));
        for ((time, spot), cell) in cells.zip(out) {
            let scenario = Scenario {
                spot,
                time,
                vol_shift,
            };
            self.check_scenario(&scenario)?;
            *cell = self.profit_at(&entries, &scenario);
        }
        Ok(())
    }

    pub fn value(&self, scenario: &Scenario) -> Result<Valuation, EngineError> {
        let entries = self.entries()?;
        self.check_scenario(scenario)?;
        let mut total = Greeks {
            price: 0.0,
            delta: 0.0,
            gamma: 0.0,
            vega: 0.0,
            theta: 0.0,
            rho: 0.0,
            d1: f64::NAN,
            d2: f64::NAN,
        };
        for leg in &self.legs {
            let shares = self.shares(leg);
            match leg.instrument {
                Instrument::Stock => {
                    total.price += shares * scenario.spot;
                    total.delta += shares;
                }
                Instrument::Option(_) => {
                    let g = greeks(&self.contract(leg, scenario))?;
                    total.price += shares * g.price;
                    total.delta += shares * g.delta;
                    total.gamma += shares * g.gamma;
                    total.vega += shares * g.vega;
                    total.theta += shares * g.theta;
                    total.rho += shares * g.rho;
                }
            }
        }
        Ok(Valuation {
            leg_values: self
                .legs
                .iter()
                .map(|leg| self.leg_value(leg, scenario))
                .collect(),
            profit: self.profit_at(&entries, scenario),
            greeks: total,
        })
    }

    /// Exact results at expiry. Profit is made of straight lines that bend only
    /// at the strikes, so checking the bends, a share price of zero and the
    /// slope beyond the last strike covers every possible price.
    pub fn summary(&self) -> Result<Summary, EngineError> {
        let entries = self.entries()?;
        let cost: f64 = self
            .legs
            .iter()
            .zip(&entries)
            .map(|(leg, entry)| self.shares(leg) * entry)
            .sum();

        let mut bends = vec![0.0];
        bends.extend(
            self.legs
                .iter()
                .filter(|leg| leg.instrument != Instrument::Stock)
                .map(|leg| leg.strike),
        );
        bends.sort_by(f64::total_cmp);
        bends.dedup();

        // Anything smaller than this is rounding, not a real profit or slope.
        let total_shares: f64 = self.legs.iter().map(|leg| self.shares(leg).abs()).sum();
        let largest = bends.iter().chain(&entries).copied().fold(0.0, f64::max);
        let snap = |x: f64, size: f64| if x.abs() <= 1e-11 * size { 0.0 } else { x };

        let profit = |spot: f64| {
            let gross: f64 = self
                .legs
                .iter()
                .zip(&entries)
                .map(|(leg, entry)| {
                    let payoff = match leg.instrument {
                        Instrument::Stock => spot,
                        Instrument::Option(kind) => (kind.sign() * (spot - leg.strike)).max(0.0),
                    };
                    self.shares(leg) * (payoff - entry)
                })
                .sum();
            snap(gross, total_shares * largest.max(spot))
        };
        let final_slope = snap(
            self.legs
                .iter()
                .filter(|leg| leg.instrument != Instrument::Option(Kind::Put))
                .map(|leg| self.shares(leg))
                .sum(),
            total_shares,
        );

        let at_bends: Vec<f64> = bends.iter().map(|&spot| profit(spot)).collect();
        let last = bends.len() - 1;
        let highest = at_bends.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let lowest = at_bends.iter().copied().fold(f64::INFINITY, f64::min);

        let mut break_evens = Vec::new();
        for (i, (&spot, &here)) in bends.iter().zip(&at_bends).enumerate() {
            if here == 0.0 {
                break_evens.push(spot);
            } else if i < last && here * at_bends[i + 1] < 0.0 {
                let width = bends[i + 1] - spot;
                break_evens.push(spot + width * here / (here - at_bends[i + 1]));
            } else if i == last && here * final_slope < 0.0 {
                break_evens.push(spot - here / final_slope);
            }
        }

        let mut edges = vec![0.0];
        edges.extend(&break_evens);
        edges.dedup();
        let mut profit_ranges: Vec<(f64, f64)> = Vec::new();
        for (i, &from) in edges.iter().enumerate() {
            let to = edges.get(i + 1).copied().unwrap_or(f64::INFINITY);
            let inside = if to.is_finite() {
                0.5 * (from + to)
            } else {
                from.max(bends[last]) + largest.max(1.0)
            };
            if profit(inside) > 0.0 {
                profit_ranges.push((from, to));
            }
        }

        Ok(Summary {
            entries,
            cost,
            max_profit: if final_slope > 0.0 {
                f64::INFINITY
            } else {
                highest
            },
            min_profit: if final_slope < 0.0 {
                f64::NEG_INFINITY
            } else {
                lowest
            },
            break_evens,
            profit_ranges,
        })
    }
}
