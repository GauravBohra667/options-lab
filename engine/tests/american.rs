//! American pricing: published values, convergence and theoretical bounds.

use options_engine::Kind::{Call, Put};
use options_engine::{Contract, EngineError, Kind, price, price_american};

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

#[test]
fn published_five_step_trees() {
    // Hull's five-step American put, and Haug's five-step Cox-Ross-Rubinstein
    // example. Small trees test the tree itself, not just its limit.
    let hull = contract(Put, 50.0, 50.0, 5.0 / 12.0, 0.10, 0.0, 0.40);
    let tree = price_american(&hull, 5).unwrap().tree_american;
    assert!((tree - 4.49).abs() < 0.005, "{tree}");

    let haug = contract(Put, 100.0, 95.0, 0.5, 0.08, 0.0, 0.30);
    let tree = price_american(&haug, 5).unwrap().tree_american;
    assert!((tree - 4.9192).abs() < 0.00005, "{tree}");
}

#[test]
fn longstaff_schwartz_finite_difference_values() {
    // Longstaff and Schwartz (2001), Table 1: American puts, strike 40, rate
    // 6%, priced by finite differences, printed to three decimals.
    for (s, v, t, american, european) in [
        (36.0, 0.2, 1.0, 4.478, 3.844),
        (38.0, 0.2, 1.0, 3.250, 2.852),
        (40.0, 0.2, 1.0, 2.314, 2.066),
        (44.0, 0.4, 2.0, 5.647, 5.202),
    ] {
        let result = price_american(&contract(Put, s, 40.0, t, 0.06, 0.0, v), 1000).unwrap();
        assert!((result.european - european).abs() < 0.0006, "{result:?}");
        // They use 50 exercise dates a year, so allow slightly more than rounding.
        assert!((result.price - american).abs() < 0.011, "{result:?}");
    }
}

#[test]
fn tree_converges_to_black_scholes() {
    for c in [
        contract(Call, 100.0, 100.0, 1.0, 0.05, 0.02, 0.2),
        contract(Put, 100.0, 100.0, 0.5, 0.03, 0.0, 0.35),
        contract(Call, 100.0, 120.0, 2.0, 0.01, 0.04, 0.3),
        contract(Put, 100.0, 85.0, 1.0, 0.05, 0.0, 0.25),
    ] {
        let exact = price(&c).unwrap();
        // The error zigzags, so compare the worst of two neighbouring trees.
        let error = |n: usize| {
            [n, n + 1]
                .map(|n| (price_american(&c, n).unwrap().tree_european - exact).abs())
                .into_iter()
                .fold(0.0, f64::max)
        };
        let (coarse, fine) = (error(50), error(2000));
        assert!(fine < 0.003, "{c:?}: {fine}");
        // First-order convergence: 40 times the steps, far smaller error.
        assert!(fine < coarse / 10.0, "{c:?}: {coarse} -> {fine}");
    }
}

#[test]
fn control_variate_settles_quickly() {
    let c = contract(Put, 100.0, 105.0, 1.0, 0.06, 0.01, 0.25);
    let best = price_american(&c, 5000).unwrap().price;
    let quick = price_american(&c, 500).unwrap();
    assert!((quick.price - best).abs() < 0.002, "{quick:?} vs {best}");
}

#[test]
fn never_worth_less_than_european_or_exercise() {
    for kind in [Call, Put] {
        for k in [60.0, 95.0, 100.0, 130.0, 300.0] {
            for t in [0.01, 0.5, 3.0] {
                for (r, q) in [(0.05, 0.0), (0.02, 0.08), (0.0, 0.0), (-0.02, 0.01)] {
                    for v in [0.0, 1e-4, 0.01, 0.1, 0.8] {
                        let c = contract(kind, 100.0, k, t, r, q, v);
                        let a = price_american(&c, 201).unwrap();
                        assert!(a.price.is_finite(), "{c:?}");
                        assert!(a.price >= a.european && a.premium >= 0.0, "{c:?} {a:?}");
                        assert!(a.price >= c.intrinsic() - 1e-12, "{c:?} {a:?}");
                    }
                }
            }
        }
    }
}

#[test]
fn no_premium_where_theory_says_none() {
    // Never exercise a call early without dividends, or a put early without
    // interest (Merton, 1973).
    let call = contract(Call, 100.0, 90.0, 1.0, 0.05, 0.0, 0.25);
    assert!(price_american(&call, 500).unwrap().premium < 1e-10);
    let put = contract(Put, 100.0, 110.0, 1.0, 0.0, 0.03, 0.25);
    assert!(price_american(&put, 500).unwrap().premium < 1e-10);
}

#[test]
fn deep_in_the_money_put_should_be_exercised() {
    let a = price_american(&contract(Put, 20.0, 100.0, 1.0, 0.08, 0.0, 0.2), 500).unwrap();
    assert!(a.exercise_now);
    assert_eq!(a.price, 80.0);
}

#[test]
fn low_volatility_uses_a_valid_tree() {
    // The usual tree would need a probability above one here.
    let c = contract(Put, 100.0, 105.0, 1.0, 0.10, 0.0, 0.002);
    let a = price_american(&c, 100).unwrap();
    assert!(a.used_forward_tree);
    // With almost no randomness, exercising at once is best.
    assert!((a.price - 5.0).abs() < 1e-9, "{a:?}");

    // Zero volatility: the best moment can fall between now and expiry.
    let waiting = contract(Call, 100.0, 95.0, 20.0, 0.10, 0.05, 0.0);
    let a = price_american(&waiting, 100).unwrap();
    let turning = (0.10_f64 * 95.0 / (0.05 * 100.0)).ln() / 0.05;
    let expected = 100.0 * (-0.05 * turning).exp() - 95.0 * (-0.10 * turning).exp();
    assert!((a.price - expected).abs() < 1e-10, "{a:?} {expected}");
}

#[test]
fn forward_tree_agrees_with_the_usual_tree() {
    // Either side of the switch between trees, the answer must not jump.
    let price_with = |vol: f64| {
        let a = price_american(&contract(Put, 100.0, 100.0, 1.0, 0.05, 0.0, vol), 400).unwrap();
        (a.used_forward_tree, a.price)
    };
    let (below, above) = (price_with(0.002499), price_with(0.002501));
    assert!(below.0 && !above.0);
    assert!((below.1 - above.1).abs() < 1e-3, "{below:?} {above:?}");
}

#[test]
fn bad_steps_are_rejected() {
    let c = contract(Put, 100.0, 100.0, 1.0, 0.05, 0.0, 0.2);
    for steps in [0, 5001] {
        assert_eq!(
            price_american(&c, steps).unwrap_err(),
            EngineError::BadSteps
        );
    }
}
