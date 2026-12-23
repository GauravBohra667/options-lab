//! European pricing: published values, independent high-precision values,
//! put-call parity, finite-difference Greeks and edge cases.

use options_engine::{Contract, EngineError, Greeks, Kind, greeks, price};

fn contract(kind: Kind, s: f64, k: f64, t: f64, r: f64, q: f64, v: f64) -> Contract {
    Contract {
        kind,
        spot: s,
        strike: k,
        time: t,
        rate: r,
        dividend: q,
        vol: v,
    }
}

/// Compares to the number of decimals the book prints.
fn published(actual: f64, book: f64, decimals: i32) {
    let half_unit = 0.5 * 10f64.powi(-decimals) * 1.000_001;
    assert!(
        (actual - book).abs() <= half_unit,
        "engine {actual}, book {book}"
    );
}

use Kind::{Call, Put};

#[test]
fn hull_textbook_values() {
    // Hull, Options, Futures, and Other Derivatives: the worked
    // Black-Scholes-Merton example, then the running Greeks example.
    let call = contract(Call, 42.0, 40.0, 0.5, 0.10, 0.0, 0.2);
    published(price(&call).unwrap(), 4.76, 2);
    published(price(&Contract { kind: Put, ..call }).unwrap(), 0.81, 2);

    let g = greeks(&contract(Call, 49.0, 50.0, 0.3846, 0.05, 0.0, 0.2)).unwrap();
    published(g.delta, 0.522, 3);
    published(g.gamma, 0.066, 3);
    published(g.theta, -4.31, 2);
    published(g.vega, 12.1, 1);
    published(g.rho, 8.91, 2);
}

#[test]
fn haug_textbook_values() {
    // Haug, The Complete Guide to Option Pricing Formulas. His cost of carry b
    // is rate minus dividend yield here.
    published(
        price(&contract(Call, 60.0, 65.0, 0.25, 0.08, 0.0, 0.3)).unwrap(),
        2.1334,
        4,
    );
    published(
        price(&contract(Put, 100.0, 95.0, 0.5, 0.10, 0.05, 0.2)).unwrap(),
        2.4648,
        4,
    );
    let on_future = contract(Call, 105.0, 100.0, 0.5, 0.10, 0.10, 0.36);
    published(greeks(&on_future).unwrap().delta, 0.5946, 4);
    let put = Contract {
        kind: Put,
        ..on_future
    };
    published(greeks(&put).unwrap().delta, -0.3566, 4);
    published(
        greeks(&contract(Call, 55.0, 60.0, 0.75, 0.10, 0.0, 0.3))
            .unwrap()
            .gamma,
        0.0278,
        4,
    );
    published(
        greeks(&contract(Call, 55.0, 60.0, 0.75, 0.10, 0.0, 0.3))
            .unwrap()
            .vega,
        18.9358,
        4,
    );
    published(
        greeks(&contract(Put, 430.0, 405.0, 1.0 / 12.0, 0.07, 0.05, 0.2))
            .unwrap()
            .theta,
        -31.1924,
        4,
    );
    published(
        greeks(&contract(Call, 72.0, 75.0, 1.0, 0.09, 0.0, 0.19))
            .unwrap()
            .rho,
        38.7325,
        4,
    );
}

#[test]
fn independent_high_precision_values() {
    let mut rows = 0;
    for line in include_str!("reference_values.csv").lines().skip(1) {
        let (kind, rest) = line.split_once(',').unwrap();
        let x: Vec<f64> = rest.split(',').map(|v| v.parse().unwrap()).collect();
        let kind = if kind == "call" { Call } else { Put };
        let g = greeks(&contract(kind, x[0], x[1], x[2], x[3], x[4], x[5])).unwrap();
        let actual = [g.price, g.delta, g.gamma, g.vega, g.theta, g.rho];
        for (i, (a, e)) in actual.iter().zip(&x[6..]).enumerate() {
            assert!(
                (a - e).abs() <= 1e-12 * e.abs().max(1.0),
                "column {i}: engine {a}, reference {e}, in {line}"
            );
        }
        rows += 1;
    }
    assert_eq!(rows, 270);
}

/// A wide spread of ordinary and awkward inputs.
fn grid() -> impl Iterator<Item = Contract> {
    let mut all = Vec::new();
    for k in [40.0, 90.0, 100.0, 115.0, 250.0] {
        for t in [1.0 / 365.0, 0.1, 1.0, 5.0] {
            for (r, q) in [(0.05, 0.0), (0.02, 0.07), (-0.01, 0.0), (0.0, 0.0)] {
                for v in [0.05, 0.2, 0.6, 2.0] {
                    all.push(contract(Call, 100.0, k, t, r, q, v));
                }
            }
        }
    }
    all.into_iter()
}

#[test]
fn put_call_parity() {
    for call in grid() {
        let put = Contract { kind: Put, ..call };
        let gap = price(&call).unwrap() - price(&put).unwrap();
        let forward = call.spot_pv() - call.strike_pv();
        assert!((gap - forward).abs() < 1e-11, "{call:?}: {gap} {forward}");
    }
}

#[test]
fn greeks_match_finite_differences() {
    // Five-point central difference: error of order h^4.
    fn slope(f: impl Fn(f64) -> f64, h: f64) -> f64 {
        (f(-2.0 * h) - 8.0 * f(-h) + 8.0 * f(h) - f(2.0 * h)) / (12.0 * h)
    }
    let mut checked = 0;
    // One day to expiry is too curved for a fair finite difference.
    for call in grid().filter(|c| c.time >= 0.1) {
        for c in [call, Contract { kind: Put, ..call }] {
            let g: Greeks = greeks(&c).unwrap();
            let p = |c: Contract| price(&c).unwrap();
            let spot = c.spot;
            let near = |name: &str, exact: f64, bumped: f64| {
                let tolerance = 2e-6 * exact.abs().max(1.0);
                assert!(
                    (exact - bumped).abs() < tolerance,
                    "{name}: {exact} vs {bumped} in {c:?}"
                );
            };
            let at_spot = |h: f64| Contract {
                spot: spot + h,
                ..c
            };
            near("delta", g.delta, slope(|h| p(at_spot(h)), 0.01));
            near(
                "gamma",
                g.gamma,
                slope(|h| greeks(&at_spot(h)).unwrap().delta, 0.01),
            );
            near(
                "vega",
                g.vega,
                slope(
                    |h| {
                        p(Contract {
                            vol: c.vol + h,
                            ..c
                        })
                    },
                    1e-4,
                ),
            );
            near(
                "theta",
                g.theta,
                -slope(
                    |h| {
                        p(Contract {
                            time: c.time + h,
                            ..c
                        })
                    },
                    1e-4,
                ),
            );
            near(
                "rho",
                g.rho,
                slope(
                    |h| {
                        p(Contract {
                            rate: c.rate + h,
                            ..c
                        })
                    },
                    1e-4,
                ),
            );
            checked += 1;
        }
    }
    assert_eq!(checked, 480);
}

#[test]
fn at_expiry_the_price_is_the_payoff() {
    for (kind, k, value, delta) in [
        (Call, 90.0, 10.0, 1.0),
        (Call, 110.0, 0.0, 0.0),
        (Put, 90.0, 0.0, 0.0),
        (Put, 110.0, 10.0, -1.0),
    ] {
        let g = greeks(&contract(kind, 100.0, k, 0.0, 0.05, 0.02, 0.2)).unwrap();
        assert_eq!((g.price, g.delta), (value, delta));
        assert_eq!((g.gamma, g.vega, g.theta, g.rho), (0.0, 0.0, 0.0, 0.0));
    }
    // Exactly on the strike, gamma and theta do not exist. Say so.
    let g = greeks(&contract(Call, 100.0, 100.0, 0.0, 0.05, 0.0, 0.2)).unwrap();
    assert_eq!((g.price, g.delta), (0.0, 0.5));
    assert!(g.gamma.is_nan() && g.theta.is_nan());
}

#[test]
fn near_zero_volatility_approaches_the_certain_value() {
    let certain = 100.0 - 95.0 * (-0.05_f64).exp();
    for vol in [0.0, 1e-12, 1e-8, 1e-4, 1e-3] {
        let c = contract(Call, 100.0, 95.0, 1.0, 0.05, 0.0, vol);
        let g = greeks(&c).unwrap();
        assert!((g.price - certain).abs() < 1e-12, "vol {vol}: {}", g.price);
        assert_eq!(g.gamma, 0.0);
        assert_eq!(price(&Contract { kind: Put, ..c }).unwrap(), 0.0);
    }
}

#[test]
fn deep_in_and_out_of_the_money_stay_sane() {
    for (s, k) in [(1e-3, 1e6), (1e6, 1e-3), (1.0, 1e9), (1e9, 1.0)] {
        for kind in [Call, Put] {
            let c = contract(kind, s, k, 1.0, 0.05, 0.01, 0.3);
            let g = greeks(&c).unwrap();
            for x in [g.price, g.delta, g.gamma, g.vega, g.theta, g.rho] {
                assert!(x.is_finite(), "{c:?} {g:?}");
            }
            assert!(g.price >= 0.0 && g.gamma >= 0.0 && g.vega >= 0.0);
        }
    }
    // A tiny out-of-the-money price must not be rounded away to zero.
    let tiny = price(&contract(Put, 100.0, 20.0, 0.25, 0.0, 0.0, 0.4)).unwrap();
    assert!(tiny > 0.0 && tiny < 1e-13);
}

#[test]
fn bad_inputs_are_rejected() {
    let ok = contract(Call, 100.0, 100.0, 1.0, 0.05, 0.0, 0.2);
    for (bad, error) in [
        (Contract { spot: 0.0, ..ok }, EngineError::BadSpot),
        (Contract { strike: -1.0, ..ok }, EngineError::BadStrike),
        (Contract { time: -0.1, ..ok }, EngineError::BadTime),
        (Contract { vol: -0.1, ..ok }, EngineError::BadVol),
        (Contract { vol: 10.1, ..ok }, EngineError::BadVol),
        (Contract { rate: 1.1, ..ok }, EngineError::BadRate),
        (
            Contract {
                spot: f64::NAN,
                ..ok
            },
            EngineError::NotFinite,
        ),
    ] {
        assert_eq!(price(&bad).unwrap_err(), error);
        assert_eq!(greeks(&bad).unwrap_err(), error);
    }
}
