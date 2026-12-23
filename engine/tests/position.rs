//! Positions: published strategies, exact limits against brute force, and
//! Greeks against finite differences.

use options_engine::Kind::{Call, Put};
use options_engine::{Contract, EngineError, Instrument, Leg, Position, Scenario, price};

fn option(kind: options_engine::Kind, quantity: f64, strike: f64, entry: Option<f64>) -> Leg {
    Leg {
        instrument: Instrument::Option(kind),
        quantity,
        strike,
        vol: 0.25,
        entry,
    }
}

fn stock(quantity: f64, entry: Option<f64>) -> Leg {
    Leg {
        instrument: Instrument::Stock,
        quantity,
        strike: 0.0,
        vol: 0.0,
        entry,
    }
}

fn position(multiplier: f64, legs: Vec<Leg>) -> Position {
    Position {
        legs,
        spot: 100.0,
        time: 0.25,
        rate: 0.04,
        dividend: 0.01,
        multiplier,
    }
}

const INF: f64 = f64::INFINITY;

#[test]
fn hull_bull_spread() {
    // Hull, "Trading strategies involving options": buy the 30 call for 3,
    // sell the 35 call for 1. Break-even 32, best 3, worst -2.
    let s = position(
        1.0,
        vec![
            option(Call, 1.0, 30.0, Some(3.0)),
            option(Call, -1.0, 35.0, Some(1.0)),
        ],
    )
    .summary()
    .unwrap();
    assert_eq!((s.cost, s.max_profit, s.min_profit), (2.0, 3.0, -2.0));
    assert_eq!(s.break_evens, [32.0]);
    assert_eq!(s.profit_ranges, [(32.0, INF)]);
}

#[test]
fn hull_butterfly() {
    // Hull: calls at 55, 60 and 65 cost 10, 7 and 5. The butterfly costs 1 and
    // makes money between 56 and 64.
    let s = position(
        1.0,
        vec![
            option(Call, 1.0, 55.0, Some(10.0)),
            option(Call, -2.0, 60.0, Some(7.0)),
            option(Call, 1.0, 65.0, Some(5.0)),
        ],
    )
    .summary()
    .unwrap();
    assert_eq!((s.cost, s.max_profit, s.min_profit), (1.0, 4.0, -1.0));
    assert_eq!(s.break_evens, [56.0, 64.0]);
    assert_eq!(s.profit_ranges, [(56.0, 64.0)]);
}

#[test]
fn limits_of_every_preset() {
    let cases: Vec<(Vec<Leg>, f64, f64, Vec<f64>)> = vec![
        // legs, best, worst, break-evens
        (
            vec![option(Call, 1.0, 100.0, Some(4.0))],
            INF,
            -400.0,
            vec![104.0],
        ),
        (
            vec![option(Put, 1.0, 100.0, Some(4.0))],
            9600.0,
            -400.0,
            vec![96.0],
        ),
        // Covered call: capped above, loses almost everything at zero.
        (
            vec![
                stock(100.0, Some(100.0)),
                option(Call, -1.0, 105.0, Some(2.0)),
            ],
            700.0,
            -9800.0,
            vec![98.0],
        ),
        (
            vec![stock(100.0, Some(100.0)), option(Put, 1.0, 95.0, Some(2.0))],
            INF,
            -700.0,
            vec![102.0],
        ),
        (
            vec![
                option(Call, 1.0, 100.0, Some(4.0)),
                option(Put, 1.0, 100.0, Some(4.0)),
            ],
            INF,
            -800.0,
            vec![92.0, 108.0],
        ),
        (
            vec![
                option(Call, 1.0, 105.0, Some(2.0)),
                option(Put, 1.0, 95.0, Some(2.0)),
            ],
            INF,
            -400.0,
            vec![91.0, 109.0],
        ),
        // Iron condor
        (
            vec![
                option(Put, 1.0, 90.0, Some(1.0)),
                option(Put, -1.0, 95.0, Some(2.0)),
                option(Call, -1.0, 105.0, Some(2.0)),
                option(Call, 1.0, 110.0, Some(1.0)),
            ],
            200.0,
            -300.0,
            vec![93.0, 107.0],
        ),
        // Sold on their own: a call or share can lose without limit, a put cannot.
        (
            vec![option(Call, -1.0, 100.0, Some(4.0))],
            400.0,
            -INF,
            vec![104.0],
        ),
        (
            vec![option(Put, -1.0, 100.0, Some(4.0))],
            400.0,
            -9600.0,
            vec![96.0],
        ),
        (
            vec![stock(-100.0, Some(100.0))],
            10_000.0,
            -INF,
            vec![100.0],
        ),
    ];
    for (legs, best, worst, break_evens) in cases {
        let s = position(100.0, legs.clone()).summary().unwrap();
        assert_eq!((s.max_profit, s.min_profit), (best, worst), "{legs:?}");
        assert_eq!(s.break_evens, break_evens, "{legs:?}");
    }
}

#[test]
fn unusual_payoffs() {
    // A box is worth the same everywhere. Priced fairly, it breaks even at
    // every price: no profit, no loss, no limits.
    let boxed = |entry: f64| {
        position(
            1.0,
            vec![
                option(Call, 1.0, 90.0, Some(entry)),
                option(Call, -1.0, 110.0, Some(0.0)),
                option(Put, 1.0, 110.0, Some(0.0)),
                option(Put, -1.0, 90.0, Some(0.0)),
            ],
        )
        .summary()
        .unwrap()
    };
    let fair = boxed(20.0);
    assert_eq!((fair.max_profit, fair.min_profit), (0.0, 0.0));
    assert!(fair.profit_ranges.is_empty());
    let cheap = boxed(19.0);
    assert_eq!((cheap.max_profit, cheap.min_profit), (1.0, 1.0));
    assert!(cheap.break_evens.is_empty());
    assert_eq!(cheap.profit_ranges, [(0.0, INF)]);
}

/// Small repeatable random numbers from 0 to 1.
fn random(seed: &mut u64) -> f64 {
    *seed = seed
        .wrapping_mul(6_364_136_223_846_793_005)
        .wrapping_add(1_442_695_040_888_963_407);
    (*seed >> 33) as f64 / (1u64 << 31) as f64
}

#[test]
fn random_positions_match_brute_force() {
    let mut seed = 7;
    for _ in 0..2000 {
        let count = 1 + (random(&mut seed) * 6.0) as usize;
        let legs: Vec<Leg> = (0..count)
            .map(|_| {
                let size = (1.0 + (random(&mut seed) * 4.0).floor())
                    * if random(&mut seed) < 0.5 { -1.0 } else { 1.0 };
                let entry = Some((random(&mut seed) * 1500.0).round() / 100.0);
                match (random(&mut seed) * 5.0) as u32 {
                    0 => stock(size * 10.0, Some(100.0)),
                    n => option(
                        if n % 2 == 0 { Call } else { Put },
                        size,
                        70.0 + 5.0 * (random(&mut seed) * 12.0).floor(),
                        entry,
                    ),
                }
            })
            .collect();
        let p = position(10.0, legs);
        let s = p.summary().unwrap();
        assert!(s.break_evens.windows(2).all(|w| w[0] < w[1]), "{s:?}");

        // Every quarter from almost zero to 400, valued at expiry.
        let spots: Vec<f64> = (0..1600).map(|i| (f64::from(i) * 0.25).max(1e-9)).collect();
        let mut profits = vec![0.0; spots.len()];
        p.profit_grid(&[0.0], &spots, 0.0, &mut profits).unwrap();
        let (mut best, mut worst) = (-INF, INF);
        for (&spot, &profit) in spots.iter().zip(&profits) {
            (best, worst) = (best.max(profit), worst.min(profit));
            let inside = s.profit_ranges.iter().any(|&(a, b)| spot > a && spot < b);
            if profit.abs() > 1e-6 {
                assert_eq!(profit > 0.0, inside, "at {spot}: {profit}, {p:?} {s:?}");
            }
        }
        // Every strike is on the scan, so limited extremes match exactly.
        if s.max_profit.is_finite() {
            assert!((best - s.max_profit).abs() < 1e-5, "{best} {s:?}");
        } else {
            assert!(profits[1599] > profits[1598]);
        }
        if s.min_profit.is_finite() {
            assert!((worst - s.min_profit).abs() < 1e-5, "{worst} {s:?}");
        } else {
            assert!(profits[1599] < profits[1598]);
        }
        for &spot in s.break_evens.iter().filter(|&&b| b > 0.0) {
            let mut zero = [f64::NAN];
            p.profit_grid(&[0.0], &[spot], 0.0, &mut zero).unwrap();
            assert!(zero[0].abs() < 1e-6, "{spot}: {zero:?}");
        }
    }
}

fn condor() -> Position {
    position(
        100.0,
        vec![
            option(Put, 1.0, 90.0, None),
            option(Put, -1.0, 95.0, None),
            option(Call, -2.0, 105.0, None),
            option(Call, 1.0, 110.0, None),
            stock(40.0, None),
        ],
    )
}

#[test]
fn opened_at_model_prices_profit_starts_at_zero() {
    let p = condor();
    let now = Scenario {
        spot: 100.0,
        time: 0.25,
        vol_shift: 0.0,
    };
    let v = p.value(&now).unwrap();
    assert_eq!(v.profit, 0.0);
    let s = p.summary().unwrap();
    assert_eq!(s.entries, v.leg_values);
    assert_eq!(s.entries[4], 100.0);
    let single = Contract {
        kind: Put,
        spot: 100.0,
        strike: 90.0,
        time: 0.25,
        rate: 0.04,
        dividend: 0.01,
        vol: 0.25,
    };
    assert_eq!(s.entries[0], price(&single).unwrap());
    assert!((s.cost - v.greeks.price).abs() < 1e-9);
}

#[test]
fn position_greeks_match_finite_differences() {
    let p = condor();
    let at = Scenario {
        spot: 103.0,
        time: 0.15,
        vol_shift: 0.03,
    };
    let g = p.value(&at).unwrap().greeks;
    let profit = |s: Scenario| p.value(&s).unwrap().profit;
    let h = 1e-3;
    let slope = |up: Scenario, down: Scenario, h: f64| (profit(up) - profit(down)) / (2.0 * h);
    let spot = |d: f64| Scenario {
        spot: at.spot + d,
        ..at
    };
    assert!((g.delta - slope(spot(h), spot(-h), h)).abs() < 1e-3);
    let bend = (profit(spot(0.01)) - 2.0 * profit(at) + profit(spot(-0.01))) / 1e-4;
    assert!((g.gamma - bend).abs() < 1e-3, "{} {bend}", g.gamma);
    let vol = |d: f64| Scenario {
        vol_shift: at.vol_shift + d,
        ..at
    };
    assert!((g.vega - slope(vol(1e-5), vol(-1e-5), 1e-5)).abs() < 1e-3);
    let time = |d: f64| Scenario {
        time: at.time + d,
        ..at
    };
    assert!((g.theta + slope(time(1e-5), time(-1e-5), 1e-5)).abs() < 1e-2);
}

#[test]
fn grid_matches_single_valuations() {
    let p = condor();
    let (times, spots) = ([0.25, 0.1, 0.0], [80.0, 100.0, 107.0, 130.0]);
    let mut grid = [0.0; 12];
    p.profit_grid(&times, &spots, -0.05, &mut grid).unwrap();
    for (i, &time) in times.iter().enumerate() {
        for (j, &spot) in spots.iter().enumerate() {
            let one = p
                .value(&Scenario {
                    spot,
                    time,
                    vol_shift: -0.05,
                })
                .unwrap();
            assert_eq!(grid[i * 4 + j], one.profit);
        }
    }
    // A shift larger than the volatility stops at zero instead of failing.
    p.profit_grid(&times, &spots, -0.9, &mut grid).unwrap();
}

#[test]
fn bad_positions_are_rejected() {
    let fails = |legs: Vec<Leg>| position(100.0, legs).summary().unwrap_err();
    let good = option(Call, 1.0, 100.0, None);
    assert_eq!(fails(vec![]), EngineError::BadLegs);
    assert_eq!(fails(vec![good; 7]), EngineError::BadLegs);
    assert_eq!(
        fails(vec![Leg {
            quantity: 0.0,
            ..good
        }]),
        EngineError::BadQuantity
    );
    assert_eq!(
        fails(vec![Leg {
            quantity: f64::NAN,
            ..good
        }]),
        EngineError::BadQuantity
    );
    assert_eq!(
        fails(vec![
            good,
            Leg {
                strike: 0.0,
                ..good
            }
        ]),
        EngineError::BadStrike
    );
    assert_eq!(
        fails(vec![good, Leg { vol: -0.1, ..good }]),
        EngineError::BadVol
    );
    assert_eq!(
        fails(vec![Leg {
            entry: Some(-1.0),
            ..good
        }]),
        EngineError::BadPrice
    );
    assert_eq!(
        position(0.0, vec![good]).summary().unwrap_err(),
        EngineError::BadQuantity
    );
    let p = position(100.0, vec![stock(1.0, None)]);
    let mut out = [0.0];
    assert_eq!(
        p.profit_grid(&[0.0], &[-1.0], 0.0, &mut out).unwrap_err(),
        EngineError::BadSpot
    );
}
