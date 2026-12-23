use options_engine::EngineError;
use options_engine::bsm::{Contract, Kind, price};
use options_engine::chain::{Check, Market, Quote, check, flag};
use options_engine::random::Random;

const MARKET: Market = Market {
    spot: 100.0,
    rate: 0.04,
    dividend: 0.01,
};
const ARBITRAGE: u32 = flag::BELOW_MINIMUM
    | flag::ABOVE_MAXIMUM
    | flag::ORDER
    | flag::SPREAD
    | flag::BUTTERFLY
    | flag::PARITY;

fn model(kind: Kind, strike: f64, time: f64, vol: f64) -> f64 {
    price(&Contract {
        kind,
        spot: MARKET.spot,
        strike,
        time,
        rate: MARKET.rate,
        dividend: MARKET.dividend,
        vol,
    })
    .unwrap()
}

/// Model prices on a skewed smile, rounded outwards to whole cents.
fn fair_chain() -> Vec<Quote> {
    let mut quotes = Vec::new();
    for time in [0.1, 0.5] {
        for step in 0..13 {
            let strike = 70.0 + 5.0 * f64::from(step);
            let vol = 0.25 - 0.15 * (strike / 100.0 - 1.0);
            for kind in [Kind::Call, Kind::Put] {
                let fair = model(kind, strike, time, vol);
                quotes.push(Quote {
                    kind,
                    strike,
                    time,
                    bid: ((fair - 0.02) * 100.0).floor().max(0.0) / 100.0,
                    ask: ((fair + 0.02) * 100.0).ceil() / 100.0,
                });
            }
        }
    }
    quotes
}

fn run(quotes: &[Quote]) -> Vec<Check> {
    check(&MARKET, quotes).unwrap()
}

fn find(quotes: &[Quote], kind: Kind, strike: f64) -> usize {
    quotes
        .iter()
        .position(|q| q.kind == kind && q.strike == strike && q.time == 0.5)
        .unwrap()
}

#[test]
fn a_fair_chain_raises_no_arbitrage_alarm() {
    let quotes = fair_chain();
    for (quote, found) in quotes.iter().zip(run(&quotes)) {
        assert_eq!(found.flags & ARBITRAGE, 0, "{quote:?} {found:?}");
        assert_eq!(found.flags & (flag::CROSSED | flag::DUPLICATE), 0);
        // The true forward sits inside a couple of cents of the quoted one.
        let gap = found.quoted_forward.unwrap() - found.forward;
        assert!(gap.abs() < 0.03, "{gap}");
    }
}

#[test]
fn recovers_the_volatility_behind_each_price() {
    let quotes = fair_chain();
    let mut seen = 0;
    for (quote, found) in quotes.iter().zip(run(&quotes)) {
        let vol = 0.25 - 0.15 * (quote.strike / 100.0 - 1.0);
        if let (Some(low), Some(high)) = (found.bid_vol, found.ask_vol) {
            assert!(low <= vol && vol <= high, "{quote:?} {found:?}");
            let mid = found.mid_vol.unwrap();
            assert!(low < mid && mid < high);
            seen += 1;
        }
    }
    assert!(seen > 35, "{seen}");
}

#[test]
fn names_each_planted_problem() {
    let clean = fair_chain();
    let with = |kind: Kind, strike: f64, bid: f64, ask: f64| {
        let mut quotes = clean.clone();
        let i = find(&quotes, kind, strike);
        (quotes[i].bid, quotes[i].ask) = (bid, ask);
        (run(&quotes)[i], i, quotes)
    };
    assert_eq!(with(Kind::Call, 100.0, 9.0, 8.0).0.flags, flag::CROSSED);
    assert_ne!(with(Kind::Call, 130.0, 0.0, 0.3).0.flags & flag::NO_BID, 0);
    assert_ne!(with(Kind::Call, 120.0, 0.5, 3.0).0.flags & flag::WIDE, 0);
    // An 80 call is worth at least 100 - 80, roughly.
    let cheap = with(Kind::Call, 80.0, 17.0, 17.1).0;
    assert_ne!(cheap.flags & flag::BELOW_MINIMUM, 0);
    assert_eq!(cheap.mid_vol, None);
    assert_ne!(cheap.flags & flag::NO_VOL, 0);
    let dear = with(Kind::Put, 70.0, 75.0, 76.0).0;
    assert_ne!(dear.flags & flag::ABOVE_MAXIMUM, 0);

    // A 110 call dearer than the 105.
    let (found, _, quotes) = with(Kind::Call, 110.0, 6.5, 6.6);
    assert_ne!(found.flags & flag::ORDER, 0);
    let partner = found.order_with.unwrap();
    assert!(quotes[partner].strike < 110.0 && quotes[partner].ask < 6.5);
    // A 95 call far cheaper than the 90, but above its own minimum.
    let (found, ..) = with(Kind::Call, 90.0, 18.0, 18.1);
    assert_ne!(found.flags & flag::SPREAD, 0);
    // A bulge too small to break either rule above.
    let (found, i, quotes) = with(Kind::Call, 105.0, 6.9, 7.0);
    assert_ne!(found.flags & flag::BUTTERFLY, 0);
    let (low, high) = found.butterfly_with.unwrap();
    assert!(quotes[low].strike < quotes[i].strike && quotes[i].strike < quotes[high].strike);
    // Only a call and put together give this one away.
    let fair = model(Kind::Call, 100.0, 0.5, 0.25);
    let (found, i, quotes) = with(Kind::Call, 100.0, fair + 0.30, fair + 0.34);
    assert_ne!(found.flags & flag::PARITY, 0);
    assert_eq!(found.parity_with, Some(find(&quotes, Kind::Put, 100.0)));
    assert_eq!(
        run(&quotes)[found.parity_with.unwrap()].parity_with,
        Some(i)
    );

    let mut twice = clean.clone();
    twice.push(clean[3]);
    let found = run(&twice);
    assert_eq!(found[3].flags & flag::DUPLICATE, flag::DUPLICATE);
    assert_eq!(
        found[twice.len() - 1].flags & flag::DUPLICATE,
        flag::DUPLICATE
    );
}

/// The engine finds violations with one pass and one hull. This looks at every
/// pair and every triple instead, on chains noisy enough to break often.
#[test]
fn matches_a_search_of_every_combination() {
    let mut caught = [0; 3];
    for seed in 0..300 {
        let mut random = Random::new(seed, 0);
        let mut quotes = Vec::new();
        for step in 0..12 {
            let strike = 75.0 + 5.0 * f64::from(step) + (0.4 * random.normal()).clamp(-2.0, 2.0);
            for kind in [Kind::Call, Kind::Put] {
                let noise = if seed % 3 == 0 { 0.8 } else { 0.15 };
                let mid = (model(kind, strike, 0.25, 0.3) + noise * random.normal()).max(0.05);
                let half = (0.1 * random.normal()).abs().min(0.9 * mid);
                let (bid, ask) = (mid - half, mid + half);
                quotes.push(Quote {
                    kind,
                    strike,
                    time: 0.25,
                    bid,
                    ask,
                });
            }
        }
        let found = run(&quotes);
        let discount = (-MARKET.rate * 0.25_f64).exp();
        let impossible = flag::BELOW_MINIMUM | flag::ABOVE_MAXIMUM;
        let compared: Vec<Quote> = (0..quotes.len())
            .filter(|&i| found[i].flags & impossible == 0)
            .map(|i| quotes[i])
            .collect();
        for (i, q) in quotes.iter().enumerate() {
            if found[i].flags & impossible != 0 {
                let others = flag::ORDER | flag::SPREAD | flag::BUTTERFLY;
                assert_eq!(found[i].flags & others, 0);
                continue;
            }
            let peers = || compared.iter().filter(|o| o.kind == q.kind);
            // Is `a` the strike that must be worth at least as much as `b`?
            let better = |a: &Quote, b: &Quote| (b.strike - a.strike) * q.kind.sign() > 0.0;
            let too_dear = peers().any(|o| better(o, q) && o.ask < q.bid - 1e-7);
            let gap = |o: &Quote| (o.strike - q.strike).abs() * discount;
            let too_cheap = peers().any(|o| better(o, q) && o.bid - q.ask > gap(o) + 1e-7);
            let bulge = peers().any(|a| {
                peers().any(|b| {
                    a.strike < q.strike && q.strike < b.strike && {
                        let weight = (b.strike - q.strike) / (b.strike - a.strike);
                        weight * a.ask + (1.0 - weight) * b.ask < q.bid - 1e-7
                    }
                })
            });
            // Pairs flag both sides, so check the side each rule is about.
            if too_dear {
                assert_ne!(found[i].flags & flag::ORDER, 0);
            }
            if too_cheap {
                assert_ne!(found[i].flags & flag::SPREAD, 0);
            }
            assert_eq!(found[i].flags & flag::BUTTERFLY != 0, bulge, "seed {seed}");
            let confirmed = |partner: Option<usize>, rule: &dyn Fn(&Quote, &Quote) -> bool| {
                partner.is_none_or(|p| rule(q, &quotes[p]) || rule(&quotes[p], q))
            };
            assert!(confirmed(found[i].order_with, &|a, b| better(a, b) && a.ask < b.bid));
            assert!(confirmed(found[i].spread_with, &|a, b| {
                better(a, b) && a.bid - b.ask > (a.strike - b.strike).abs() * discount
            }));
            for (count, hit) in caught.iter_mut().zip([too_dear, too_cheap, bulge]) {
                *count += i32::from(hit);
            }
        }
    }
    assert!(caught.iter().all(|&c| c > 100), "{caught:?}");
}

#[test]
fn an_impossible_price_does_not_taint_its_neighbours() {
    let mut quotes = fair_chain();
    let bad = find(&quotes, Kind::Call, 70.0);
    (quotes[bad].bid, quotes[bad].ask) = (27.0, 27.1);
    let twin = find(&quotes, Kind::Put, 70.0);
    for (i, found) in run(&quotes).iter().enumerate() {
        assert_eq!(found.flags & ARBITRAGE != 0, i == bad || i == twin, "{i}");
    }
}

#[test]
fn a_wrong_share_price_shows_up_as_parity_everywhere() {
    let quotes = fair_chain();
    let wrong = Market {
        spot: 103.0,
        ..MARKET
    };
    let found = check(&wrong, &quotes).unwrap();
    let broken = found.iter().filter(|c| c.flags & flag::PARITY != 0).count();
    assert!(broken > quotes.len() * 9 / 10);
    // The quotes still reveal the forward they were made with.
    let last = found.last().unwrap();
    let truth = 100.0 * (0.03_f64 * 0.5).exp();
    assert!((last.quoted_forward.unwrap() - truth).abs() < 0.03);
    assert!((last.forward - truth).abs() > 2.0);
}

#[test]
fn rejects_unusable_input() {
    let good = fair_chain()[0];
    let try_one = |quote: Quote| check(&MARKET, &[quote]).unwrap_err();
    assert_eq!(check(&MARKET, &[]).unwrap_err(), EngineError::BadQuotes);
    assert_eq!(
        check(&MARKET, &[good; 5_001]).unwrap_err(),
        EngineError::BadQuotes
    );
    assert_eq!(try_one(Quote { bid: -1.0, ..good }), EngineError::BadPrice);
    assert_eq!(try_one(Quote { ask: 0.0, ..good }), EngineError::BadPrice);
    assert_eq!(
        try_one(Quote {
            ask: f64::NAN,
            ..good
        }),
        EngineError::BadPrice
    );
    assert_eq!(
        try_one(Quote {
            strike: 0.0,
            ..good
        }),
        EngineError::BadStrike
    );
    assert_eq!(try_one(Quote { time: 0.0, ..good }), EngineError::Expired);
}
