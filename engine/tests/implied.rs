//! Implied volatility: published value, round trips and clear errors.

use options_engine::Kind::{Call, Put};
use options_engine::{Contract, EngineError, implied_vol, price};

const BASE: Contract = Contract {
    kind: Call,
    spot: 100.0,
    strike: 100.0,
    time: 0.5,
    rate: 0.04,
    dividend: 0.01,
    vol: 0.2,
};

#[test]
fn hull_textbook_value() {
    // Hull: a call at 1.875 with S 21, K 20, r 10% and three months left has
    // an implied volatility of 23.5%.
    let c = Contract {
        spot: 21.0,
        strike: 20.0,
        time: 0.25,
        rate: 0.10,
        dividend: 0.0,
        ..BASE
    };
    let solved = implied_vol(&c, 1.875).unwrap();
    assert!((solved.vol - 0.235).abs() < 0.0005, "{solved:?}");
}

#[test]
fn recovers_the_volatility_it_was_given() {
    let (mut solved_count, mut worst) = (0, 0.0_f64);
    for kind in [Call, Put] {
        for strike in [30.0, 70.0, 95.0, 100.0, 105.0, 140.0, 300.0] {
            for time in [1.0 / 365.0, 0.08, 0.5, 2.0, 10.0] {
                for vol in [0.01, 0.05, 0.2, 0.5, 1.5, 4.0] {
                    let c = Contract {
                        kind,
                        strike,
                        time,
                        vol,
                        ..BASE
                    };
                    let market = price(&c).unwrap();
                    match implied_vol(&c, market) {
                        Ok(solved) => {
                            // The price itself must always be matched.
                            assert!(solved.residual.abs() < 1e-11, "{c:?} {solved:?}");
                            // The volatility can only be as exact as the price
                            // allows: one rounding error in price, over vega.
                            let limit = 1e-9 + 2e-13 / solved.vega;
                            let error = (solved.vol - vol).abs();
                            assert!(error < limit, "{c:?} {solved:?} error {error}");
                            assert!(solved.newton_steps + solved.bisection_steps < 100);
                            worst = worst.max(error);
                            solved_count += 1;
                        }
                        // Allowed only when the price truly holds no information.
                        Err(EngineError::NoTimeValue | EngineError::BadPrice) => {
                            let floor = (kind.sign() * (c.spot_pv() - c.strike_pv())).max(0.0);
                            assert!(market - floor < 1e-12, "{c:?}");
                        }
                        // At extreme volatility the price rounds to its ceiling.
                        Err(EngineError::PriceTooHigh) => {
                            let ceiling = if kind == Call {
                                c.spot_pv()
                            } else {
                                c.strike_pv()
                            };
                            assert!(ceiling - market < 1e-12, "{c:?}");
                        }
                        Err(other) => panic!("{c:?}: {other:?}"),
                    }
                }
            }
        }
    }
    assert!(worst < 1e-6, "{worst:e}");
    // Guards against the solver giving up on cases it should solve. The rest were
    // each shown above to carry no volatility information.
    assert!(solved_count >= 290, "{solved_count}");
}

#[test]
fn bisection_rescues_newton() {
    // A far out-of-the-money option with a rich price: Newton overshoots.
    let mut rescued = 0;
    for strike in [101.0, 150.0, 400.0, 2000.0] {
        for market in [0.01, 1.0, 20.0, 60.0, 90.0] {
            let c = Contract {
                strike,
                time: 0.05,
                ..BASE
            };
            if let Ok(solved) = implied_vol(&c, market) {
                assert!(solved.residual.abs() < 1e-10, "{solved:?}");
                rescued += solved.bisection_steps;
            }
        }
    }
    assert!(rescued > 0, "the fallback was never exercised");
}

#[test]
fn impossible_prices_get_a_specific_error() {
    let itm = Contract {
        strike: 80.0,
        ..BASE
    };
    let floor = itm.spot_pv() - itm.strike_pv();
    let error = |c: &Contract, p: f64| implied_vol(c, p).unwrap_err();
    assert_eq!(error(&itm, floor - 0.01), EngineError::PriceTooLow);
    assert_eq!(error(&itm, floor), EngineError::NoTimeValue);
    assert_eq!(error(&itm, 100.0), EngineError::PriceTooHigh);
    assert_eq!(error(&BASE, 0.0), EngineError::BadPrice);
    assert_eq!(error(&BASE, -1.0), EngineError::BadPrice);
    assert_eq!(error(&BASE, f64::NAN), EngineError::NotFinite);
    assert_eq!(
        error(&Contract { time: 0.0, ..BASE }, 5.0),
        EngineError::Expired
    );
    let one_hour = Contract {
        time: 1.0 / 8760.0,
        ..BASE
    };
    assert_eq!(error(&one_hour, 50.0), EngineError::VolAboveLimit);
}
