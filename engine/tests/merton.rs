use options_engine::bsm::{Contract, Kind, price};
use options_engine::{EngineError, Jumps, price_with_jumps};

/// d'Halluin, Forsyth and Vetzal, "Robust numerical methods for contingent
/// claims under jump diffusion processes" (2005). Table 1 has the inputs, and
/// the finest grids in Tables 2 and 3 the prices. Their grids still close in on
/// the exact value, which is why the last digits are not compared.
#[test]
fn matches_published_prices_with_falls() {
    let (log_mean, spread) = (-0.90_f64, 0.45_f64);
    let jumps = Jumps {
        rate: 0.10,
        mean: (log_mean + 0.5 * spread * spread).exp() - 1.0,
        spread,
    };
    assert!((jumps.log_mean() - log_mean).abs() < 1e-14);
    for (kind, spot, expected) in [
        (Kind::Call, 90.0, 0.527_637),
        (Kind::Call, 100.0, 4.391_243),
        (Kind::Call, 110.0, 12.643_404),
        (Kind::Put, 100.0, 3.149_023),
    ] {
        let option = Contract {
            kind,
            spot,
            strike: 100.0,
            time: 0.25,
            rate: 0.05,
            dividend: 0.0,
            vol: 0.15,
        };
        let value = price_with_jumps(&option, &jumps).unwrap();
        assert!((value - expected).abs() < 5e-6, "{value} vs {expected}");
    }
}

/// Haug, The Complete Guide to Option Pricing Formulas, as corrected in
/// QuantLib's jumpdiffusion.cpp, which adds the terms Haug's book leaves out.
/// Volatility is 25% in all, and `share` of the variance comes from jumps that
/// average zero.
#[test]
fn matches_haugs_table() {
    for (strike, time, rate, share, expected) in [
        (80.0, 0.10, 1.0, 0.25, 20.67),
        (80.0, 0.50, 10.0, 0.25, 23.61),
        (90.0, 0.25, 5.0, 0.25, 12.75),
        (100.0, 0.10, 10.0, 0.25, 3.53),
        (110.0, 0.50, 10.0, 0.25, 4.74),
        (120.0, 0.50, 10.0, 0.25, 2.25),
        (80.0, 0.25, 1.0, 0.50, 21.83),
        (90.0, 0.50, 5.0, 0.50, 15.41),
        (100.0, 0.10, 5.0, 0.50, 3.39),
        (110.0, 0.25, 10.0, 0.50, 2.14),
        (120.0, 0.50, 1.0, 0.50, 2.15),
        (80.0, 0.10, 1.0, 0.75, 20.79),
        (90.0, 0.50, 10.0, 0.75, 15.40),
        (110.0, 0.50, 1.0, 0.75, 3.99),
        (120.0, 0.50, 10.0, 0.75, 2.23),
    ] {
        let option = Contract {
            kind: Kind::Call,
            spot: 100.0,
            strike,
            time,
            rate: 0.08,
            dividend: 0.0,
            vol: 0.25 * f64::sqrt(1.0 - share),
        };
        let jumps = Jumps {
            rate,
            mean: 0.0,
            spread: 0.25 * f64::sqrt(share / rate),
        };
        let value = price_with_jumps(&option, &jumps).unwrap();
        assert!((value - expected).abs() < 0.01, "{value} vs {expected}");
    }
}

fn option(kind: Kind) -> Contract {
    Contract {
        kind,
        spot: 100.0,
        strike: 95.0,
        time: 0.75,
        rate: 0.04,
        dividend: 0.02,
        vol: 0.2,
    }
}

/// A call less a put is shares and cash, whatever the share does.
#[test]
fn keeps_put_call_parity() {
    for rate in [0.0, 0.5, 6.0, 50.0] {
        for mean in [-0.5, -0.1, 0.0, 0.4] {
            for spread in [0.0, 0.3] {
                let jumps = Jumps { rate, mean, spread };
                let call = price_with_jumps(&option(Kind::Call), &jumps).unwrap();
                let put = price_with_jumps(&option(Kind::Put), &jumps).unwrap();
                let parity = option(Kind::Call).spot_pv() - option(Kind::Call).strike_pv();
                assert!((call - put - parity).abs() < 1e-9, "{jumps:?}");
            }
        }
    }
}

#[test]
fn agrees_with_black_scholes_where_it_should() {
    let plain = price(&option(Kind::Put)).unwrap();
    let none = Jumps {
        rate: 0.0,
        mean: -0.3,
        spread: 0.2,
    };
    assert_eq!(price_with_jumps(&option(Kind::Put), &none).unwrap(), plain);
    let harmless = Jumps {
        rate: 5.0,
        mean: 0.0,
        spread: 0.0,
    };
    let value = price_with_jumps(&option(Kind::Put), &harmless).unwrap();
    assert!((value - plain).abs() < 1e-12);

    // Many tiny jumps blend into ordinary volatility.
    let tiny = Jumps {
        rate: 100.0,
        mean: 0.0,
        spread: 0.01,
    };
    let blended = Contract {
        vol: tiny.total_vol(0.2),
        ..option(Kind::Put)
    };
    let value = price_with_jumps(&option(Kind::Put), &tiny).unwrap();
    assert!((value - price(&blended).unwrap()).abs() < 1e-3);
}

#[test]
fn rejects_jumps_outside_its_limits() {
    let jumps = Jumps {
        rate: 90.0,
        mean: 0.1,
        spread: 0.1,
    };
    let long = Contract {
        time: 2.0,
        ..option(Kind::Call)
    };
    assert_eq!(
        price_with_jumps(&long, &jumps).unwrap_err(),
        EngineError::BadJumps
    );
    let broken = Jumps {
        mean: f64::NAN,
        ..jumps
    };
    assert_eq!(
        price_with_jumps(&option(Kind::Call), &broken).unwrap_err(),
        EngineError::NotFinite
    );
}
