use options_engine::EngineError;
use options_engine::bsm::{Contract, Kind, price};
use options_engine::montecarlo::{Checkpoint, Estimate, simulate};

fn option(kind: Kind, strike: f64) -> Contract {
    Contract {
        kind,
        spot: 100.0,
        strike,
        time: 0.5,
        rate: 0.05,
        dividend: 0.02,
        vol: 0.25,
    }
}

type Method = (&'static str, fn(&Checkpoint) -> Estimate);
const METHODS: [Method; 4] = [
    ("plain", |c| c.plain),
    ("antithetic", |c| c.antithetic),
    ("control", |c| c.control),
    ("both", |c| c.both),
];

/// The whole claim of a standard error: across many independent runs, 95% of
/// the ranges must hold the exact price. Too few means it is over-confident,
/// too many means it is wasteful.
#[test]
fn error_bars_are_honest() {
    for (kind, strike) in [(Kind::Call, 100.0), (Kind::Put, 90.0), (Kind::Call, 120.0)] {
        let option = option(kind, strike);
        let exact = price(&option).unwrap();
        let runs = 2_000;
        let mut inside = [0; 4];
        let mut pull = [0.0; 4];
        for seed in 0..runs {
            let result = simulate(&option, seed, &[4_000]).unwrap()[0];
            for (i, (_, method)) in METHODS.iter().enumerate() {
                let estimate = method(&result);
                let miss = (estimate.price - exact) / estimate.standard_error;
                inside[i] += i32::from(miss.abs() < 1.96);
                pull[i] += miss;
            }
        }
        for (i, (name, _)) in METHODS.iter().enumerate() {
            let share = f64::from(inside[i]) / runs as f64;
            // Four standard errors of a 95% proportion over 2,000 runs is 2%.
            assert!((share - 0.95).abs() < 0.02, "{name} {strike}: {share}");
            // No lean to one side: the average miss is near zero.
            let lean = pull[i] / runs as f64;
            assert!(lean.abs() < 0.12, "{name} {strike}: {lean}");
        }
    }
}

#[test]
fn error_halves_with_four_times_the_paths() {
    let steps = simulate(&option(Kind::Call, 100.0), 1, &[10_000, 40_000, 160_000]).unwrap();
    for (name, method) in METHODS {
        for pair in steps.windows(2) {
            let ratio = method(&pair[0]).standard_error / method(&pair[1]).standard_error;
            assert!((ratio - 2.0).abs() < 0.1, "{name}: {ratio}");
        }
    }
}

#[test]
fn both_techniques_help() {
    for (kind, strike) in [(Kind::Call, 90.0), (Kind::Call, 100.0), (Kind::Put, 100.0)] {
        let last = simulate(&option(kind, strike), 3, &[100_000]).unwrap()[0];
        let plain = last.plain.standard_error;
        assert!(last.antithetic.standard_error < 0.85 * plain);
        assert!(last.control.standard_error < 0.7 * plain);
        assert!(last.both.standard_error < last.antithetic.standard_error);
    }
}

#[test]
fn a_million_paths_agree_with_the_formula() {
    let option = option(Kind::Call, 105.0);
    let exact = price(&option).unwrap();
    let last = simulate(&option, 9, &[1_000_000]).unwrap()[0];
    for (name, method) in METHODS {
        let estimate = method(&last);
        assert!(estimate.standard_error < 0.015, "{name}");
        let miss = (estimate.price - exact).abs();
        assert!(miss < 4.0 * estimate.standard_error, "{name}: {miss}");
    }
}

#[test]
fn stopping_to_report_changes_nothing() {
    let option = option(Kind::Put, 100.0);
    let direct = simulate(&option, 5, &[20_000]).unwrap()[0];
    let stops = simulate(&option, 5, &[100, 1_002, 20_000]).unwrap()[2];
    for (_, method) in METHODS {
        assert_eq!(method(&direct), method(&stops));
    }
}

#[test]
fn certain_outcomes_have_no_error() {
    for change in [
        Contract {
            vol: 0.0,
            ..option(Kind::Call, 90.0)
        },
        Contract {
            time: 0.0,
            ..option(Kind::Call, 90.0)
        },
        Contract {
            vol: 0.0,
            ..option(Kind::Call, 150.0)
        },
    ] {
        let last = simulate(&change, 1, &[100]).unwrap()[0];
        for (name, method) in METHODS {
            let estimate = method(&last);
            assert!(
                (estimate.price - price(&change).unwrap()).abs() < 1e-9,
                "{name}"
            );
            assert!(estimate.standard_error < 1e-9, "{name}");
        }
    }
}

#[test]
fn rejects_bad_path_counts() {
    let option = option(Kind::Call, 100.0);
    for bad in [
        &[][..],
        &[5],
        &[7],
        &[4],
        &[100, 100],
        &[200, 100],
        &[20_000_000],
    ] {
        assert_eq!(
            simulate(&option, 1, bad).unwrap_err(),
            EngineError::BadPaths
        );
    }
}
