use options_engine::bsm::{Contract, Kind, greeks, price};
use options_engine::{EngineError, Hedge, Jumps, price_with_jumps};

fn option(kind: Kind) -> Contract {
    Contract {
        kind,
        spot: 100.0,
        strike: 100.0,
        time: 0.25,
        rate: 0.04,
        dividend: 0.0,
        vol: 0.2,
    }
}

fn hedge(kind: Kind) -> Hedge {
    Hedge {
        option: option(kind),
        quantity: 100.0,
        realised: 0.2,
        jumps: Jumps::default(),
        drift: 0.04,
        steps: 90,
        hedge_every: 1,
        cost: 0.0,
    }
}

/// Mean and standard deviation of the final profit.
fn spread(hedge: &Hedge, paths: u64) -> (f64, f64) {
    let profits: Vec<f64> = (0..paths)
        .map(|path| hedge.outcome(11, path).last.profit)
        .collect();
    let mean = profits.iter().sum::<f64>() / paths as f64;
    let squares: f64 = profits.iter().map(|p| (p - mean).powi(2)).sum();
    (mean, (squares / (paths - 1) as f64).sqrt())
}

/// Hull, Options, Futures and Other Derivatives, "Simulation of delta hedging":
/// a bank sells calls on 100,000 shares and hedges weekly for 20 weeks. The
/// prices and the $263,300 cost are also printed in arXiv:math/0703714,
/// Example 4.1.
#[test]
fn matches_hulls_hedging_example() {
    let weekly = [
        48.12, 47.37, 50.25, 51.75, 53.12, 53.00, 51.87, 51.38, 53.00, 49.88, 48.50, 49.88, 50.37,
        52.13, 51.88, 52.87, 54.87, 54.62, 55.87, 57.25,
    ];
    let hedge = Hedge {
        option: Contract {
            kind: Kind::Call,
            spot: 49.0,
            strike: 50.0,
            time: 20.0 / 52.0,
            rate: 0.05,
            dividend: 0.0,
            vol: 0.2,
        },
        quantity: -100_000.0,
        realised: 0.2,
        jumps: Jumps::default(),
        drift: 0.05,
        steps: 20,
        hedge_every: 1,
        cost: 0.0,
    };
    let premium = 100_000.0 * price(&hedge.option).unwrap();
    assert!((premium - 240_000.0).abs() < 100.0, "{premium}");
    let mut shares = Vec::new();
    let last = hedge
        .run(weekly.into_iter(), |m| shares.push(m.shares))
        .last;
    // Hull's cost leaves out the premium, which our profit includes with interest.
    let cost = premium * (0.05_f64 * 20.0 / 52.0).exp() - last.profit;
    // Hull rounds every delta to three places and every cost to $100.
    assert!((cost - 263_300.0).abs() < 300.0, "{cost}");
    assert!((shares[0] - 52_200.0).abs() < 50.0);
    assert_eq!(shares[20], 0.0);
}

/// When interest is the only growth, no hedging rule can change the average:
/// it is the option's price at the real volatility less the price paid.
#[test]
fn average_profit_is_the_difference_in_price() {
    for (kind, dividend, realised, hedge_every, quantity) in [
        (Kind::Call, 0.0, 0.3, 1, 100.0),
        (Kind::Call, 0.03, 0.3, 7, -100.0),
        (Kind::Put, 0.03, 0.12, 1, 100.0),
        (Kind::Put, 0.0, 0.2, 90, 100.0),
        (Kind::Call, 0.03, 0.25, 0, 100.0),
    ] {
        let hedge = Hedge {
            option: Contract {
                dividend,
                ..option(kind)
            },
            realised,
            hedge_every,
            quantity,
            ..hedge(kind)
        };
        let fair = Contract {
            vol: realised,
            ..hedge.option
        };
        let edge = quantity * (price(&fair).unwrap() - price(&hedge.option).unwrap());
        let expected = edge * (hedge.option.rate * hedge.option.time).exp();
        let paths = 40_000;
        let (mean, deviation) = spread(&hedge, paths);
        let error = deviation / (paths as f64).sqrt();
        assert!(
            (mean - expected).abs() < 3.5 * error,
            "{mean} vs {expected}, standard error {error}"
        );
    }
}

/// Derman and Kamal, "When You Cannot Hedge Continuously" (1999): with the
/// right volatility, an at-the-money hedge misses by about
/// sqrt(pi / 4) * vega * vol / sqrt(number of hedges).
#[test]
fn hedging_error_shrinks_as_theory_says() {
    let vega = 100.0 * greeks(&option(Kind::Call)).unwrap().vega;
    let mut previous = f64::INFINITY;
    for hedges in [25, 100, 400] {
        let hedge = Hedge {
            steps: hedges,
            ..hedge(Kind::Call)
        };
        let (_, deviation) = spread(&hedge, 20_000);
        let theory = (std::f64::consts::PI / 4.0 / hedges as f64).sqrt() * vega * 0.2;
        assert!(
            (deviation / theory - 1.0).abs() < 0.08,
            "{deviation} vs {theory}"
        );
        assert!(deviation < 0.55 * previous);
        previous = deviation;
    }
}

/// A call and a put with the same strike differ only by shares and cash, which
/// a hedge copies exactly. So both must end with the same profit on every path.
#[test]
fn hedged_call_and_put_match() {
    let (call, put) = (hedge(Kind::Call), hedge(Kind::Put));
    for path in 0..200 {
        let gap = call.outcome(3, path).last.profit - put.outcome(3, path).last.profit;
        assert!(gap.abs() < 1e-8, "{gap}");
    }
}

#[test]
fn buyer_and_seller_mirror_each_other_except_for_costs() {
    let buyer = Hedge {
        cost: 0.001,
        ..hedge(Kind::Call)
    };
    let seller = Hedge {
        quantity: -100.0,
        ..buyer
    };
    for path in 0..100 {
        let (a, b) = (buyer.outcome(5, path).last, seller.outcome(5, path).last);
        assert!((a.costs - b.costs).abs() < 1e-9 && a.costs < 0.0);
        assert!((a.gamma + b.gamma).abs() < 1e-9 && a.gamma > 0.0);
        assert!((a.theta + b.theta).abs() < 1e-9 && a.theta < 0.0);
    }
}

#[test]
fn parts_explain_the_profit() {
    // Hedging every step leaves no delta. The remainder fades as steps shrink.
    let average = |steps: usize| {
        let hedge = Hedge {
            steps,
            realised: 0.3,
            cost: 0.0005,
            ..hedge(Kind::Call)
        };
        let (mut missed, mut size) = (0.0, 0.0);
        for path in 0..2_000 {
            let last = hedge.outcome(9, path).last;
            assert!((last.option_delta + last.hedge_delta).abs() < 1e-8);
            missed += last.remainder.abs();
            size += last.gamma.abs();
        }
        missed / size
    };
    let (coarse, fine) = (average(90), average(1_440));
    assert!(coarse < 0.1, "{coarse}");
    assert!(fine < 0.5 * coarse, "{fine} vs {coarse}");
}

#[test]
fn costs_match_a_hand_count() {
    // Hedge once: one trade at the start, one to close.
    let hedge = Hedge {
        hedge_every: 1_000,
        cost: 0.01,
        ..hedge(Kind::Put)
    };
    let outcome = hedge.outcome(1, 0);
    let shares = -100.0 * greeks(&hedge.option).unwrap().delta;
    let expected = -0.01 * shares * (100.0 + outcome.last.spot);
    assert_eq!(outcome.trades, 2);
    assert!((outcome.last.costs - expected).abs() < 1e-9);

    // Never hedge: the payoff, less the premium with interest.
    let bare = Hedge {
        hedge_every: 0,
        ..hedge
    };
    let outcome = bare.outcome(1, 0);
    let payoff = (100.0 - outcome.last.spot).max(0.0);
    let premium = price(&bare.option).unwrap() * 0.01_f64.exp();
    assert_eq!((outcome.trades, outcome.last.costs), (0, 0.0));
    assert!((outcome.last.profit - 100.0 * (payoff - premium)).abs() < 1e-9);
}

#[test]
fn direction_matters_only_without_a_hedge() {
    let mean = |drift: f64, hedge_every: usize| {
        let hedge = Hedge {
            drift,
            hedge_every,
            ..hedge(Kind::Call)
        };
        spread(&hedge, 20_000).0
    };
    assert!((mean(0.4, 1) - mean(-0.4, 1)).abs() < 5.0);
    assert!(mean(0.4, 0) - mean(-0.4, 0) > 500.0);
}

#[test]
fn paths_repeat_and_show_the_chosen_volatility() {
    let hedge = Hedge {
        realised: 0.35,
        steps: 1_000,
        ..hedge(Kind::Call)
    };
    let first: Vec<_> = hedge.prices(42, 7).collect();
    assert_eq!(first, hedge.prices(42, 7).collect::<Vec<_>>());
    assert_ne!(first, hedge.prices(42, 8).collect::<Vec<_>>());
    assert_ne!(first, hedge.prices(43, 7).collect::<Vec<_>>());
    let average = (0..200).map(|p| hedge.outcome(42, p).realised).sum::<f64>() / 200.0;
    assert!((average - 0.35).abs() < 0.003, "{average}");
}

#[test]
fn extreme_inputs_stay_finite() {
    for vol in [0.0, 0.01, 3.0] {
        for realised in [0.0, 0.01, 3.0] {
            for hedge_every in [0, 1, 8] {
                for time in [1.0 / 365.0, 1.0] {
                    let hedge = Hedge {
                        option: Contract {
                            vol,
                            time,
                            rate: 0.0,
                            ..option(Kind::Call)
                        },
                        realised,
                        hedge_every,
                        drift: 0.0,
                        ..hedge(Kind::Call)
                    };
                    hedge.run(hedge.prices(1, 1), |m| {
                        assert!(m.profit.is_finite() && m.remainder.is_finite(), "{hedge:?}");
                    });
                }
            }
        }
    }
}

#[test]
fn rejects_bad_inputs() {
    let good = hedge(Kind::Call);
    assert_eq!(good.validate(), Ok(()));
    let expired = Contract {
        time: 0.0,
        ..good.option
    };
    let bad = [
        (
            Hedge {
                option: expired,
                ..good
            },
            EngineError::BadTime,
        ),
        (
            Hedge {
                quantity: 0.0,
                ..good
            },
            EngineError::BadQuantity,
        ),
        (
            Hedge {
                realised: -0.1,
                ..good
            },
            EngineError::BadVol,
        ),
        (Hedge { drift: 2.0, ..good }, EngineError::BadRate),
        (Hedge { steps: 0, ..good }, EngineError::BadSteps),
        (
            Hedge {
                steps: 5_001,
                ..good
            },
            EngineError::BadSteps,
        ),
        (Hedge { cost: -0.1, ..good }, EngineError::BadCost),
        (
            Hedge {
                cost: f64::NAN,
                ..good
            },
            EngineError::NotFinite,
        ),
    ];
    for (hedge, expected) in bad {
        assert_eq!(hedge.validate(), Err(expected));
    }
}

/// Four falls a year, of 12% on average.
const CRASHES: Jumps = Jumps {
    rate: 4.0,
    mean: -0.12,
    spread: 0.05,
};

/// The same rule as without jumps, now against Merton's formula. It also shows
/// that the paths and the formula describe the same model.
#[test]
fn average_profit_with_jumps_matches_merton() {
    for (kind, jumps, hedge_every, quantity) in [
        (Kind::Call, CRASHES, 1, -100.0),
        (Kind::Put, CRASHES, 0, 100.0),
        (
            Kind::Put,
            Jumps {
                rate: 20.0,
                mean: 0.03,
                spread: 0.1,
            },
            4,
            100.0,
        ),
    ] {
        let hedge = Hedge {
            jumps,
            hedge_every,
            quantity,
            option: Contract {
                dividend: 0.03,
                ..option(kind)
            },
            ..hedge(kind)
        };
        let fair = price_with_jumps(&hedge.option, &jumps).unwrap();
        let edge = quantity * (fair - price(&hedge.option).unwrap());
        let expected = edge * (hedge.option.rate * hedge.option.time).exp();
        let paths = 40_000;
        let (mean, deviation) = spread(&hedge, paths);
        let error = deviation / (paths as f64).sqrt();
        assert!(
            (mean - expected).abs() < 3.5 * error,
            "{mean} vs {expected}, standard error {error}"
        );
    }
}

#[test]
fn jumps_arrive_at_the_chosen_pace_and_size() {
    let hedge = Hedge {
        jumps: CRASHES,
        ..hedge(Kind::Call)
    };
    let calm = Hedge {
        jumps: Jumps::default(),
        ..hedge
    };
    // Taking the jumps away leaves the smooth moves, up to the steady drag.
    let drag = (-CRASHES.drag() * 0.25 / 90.0).exp();
    let (mut counts, mut sizes) = (Vec::new(), Vec::new());
    for path in 0..20_000 {
        let (mut a, mut b) = (100.0, 100.0);
        let mut total = 0;
        for (with, without) in hedge.prices(8, path).zip(calm.prices(8, path)) {
            let factor = (with.spot / a) / (without.spot / b * drag);
            if with.jumps == 0 {
                assert!((factor - 1.0).abs() < 1e-12);
            } else if with.jumps == 1 {
                sizes.push(factor);
            }
            total += with.jumps;
            (a, b) = (with.spot, without.spot);
        }
        assert_eq!(total, hedge.outcome(8, path).last.jumps);
        counts.push(f64::from(total));
    }
    let stats = |x: &[f64]| {
        let mean = x.iter().sum::<f64>() / x.len() as f64;
        let variance = x.iter().map(|v| (v - mean).powi(2)).sum::<f64>() / x.len() as f64;
        (mean, variance)
    };
    // A Poisson count has the same mean and variance: one jump per quarter.
    let (mean, variance) = stats(&counts);
    assert!((mean - 1.0).abs() < 0.03, "{mean}");
    assert!((variance - 1.0).abs() < 0.05, "{variance}");
    let none = counts.iter().filter(|c| **c == 0.0).count() as f64 / 20_000.0;
    assert!((none - (-1.0_f64).exp()).abs() < 0.015, "{none}");
    let (mean, variance) = stats(&sizes);
    assert!((mean - 0.88).abs() < 0.002, "{mean}");
    assert!((variance.sqrt() / 0.88 - 0.05).abs() < 0.002, "{variance}");
}

/// The point of the feature: hedging more often removes nearly all risk when
/// the share moves smoothly, and hardly any of the risk that comes from jumps.
#[test]
fn hedging_more_often_does_not_help_with_jumps() {
    let risk = |jumps: Jumps, steps: usize| {
        let hedge = Hedge {
            jumps,
            steps,
            quantity: -100.0,
            ..hedge(Kind::Call)
        };
        spread(&hedge, 10_000).1
    };
    let smooth = risk(Jumps::default(), 400) / risk(Jumps::default(), 25);
    let jumpy = risk(CRASHES, 400) / risk(CRASHES, 25);
    assert!(smooth < 0.3, "{smooth}");
    assert!(jumpy > 0.9, "{jumpy}");
}

#[test]
fn jump_steps_have_their_own_part() {
    let hedge = Hedge {
        jumps: CRASHES,
        cost: 0.001,
        quantity: -100.0,
        hedge_every: 4,
        ..hedge(Kind::Put)
    };
    let mut jumped = 0;
    for path in 0..300 {
        let mut before = Default::default();
        let last = hedge
            .run(hedge.prices(6, path), |m| {
                let sum = m.option_delta
                    + m.hedge_delta
                    + m.gamma
                    + m.theta
                    + m.jump
                    + m.interest
                    + m.dividends
                    + m.costs
                    + m.remainder;
                assert!((sum - m.profit).abs() < 1e-8);
                let (jump, jumps): (f64, u32) = before;
                if m.jumps == jumps {
                    assert_eq!(m.jump, jump);
                }
                before = (m.jump, m.jumps);
            })
            .last;
        assert_eq!(last.jumps == 0, last.jump == 0.0);
        jumped += usize::from(last.jumps > 0);
    }
    assert!(jumped > 150);
}

#[test]
fn rejects_bad_jumps() {
    for jumps in [
        Jumps {
            rate: -1.0,
            ..CRASHES
        },
        Jumps {
            rate: 101.0,
            ..CRASHES
        },
        Jumps {
            mean: -1.0,
            ..CRASHES
        },
        Jumps {
            spread: -0.1,
            ..CRASHES
        },
    ] {
        let hedge = Hedge {
            jumps,
            ..hedge(Kind::Call)
        };
        assert_eq!(hedge.validate().unwrap_err(), EngineError::BadJumps);
    }
}
