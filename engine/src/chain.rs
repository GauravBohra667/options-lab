//! Checks a list of option quotes and works out their implied volatilities.
//!
//! Every arbitrage check uses prices you could trade at: buying at the ask and
//! selling at the bid. So a violation is a real risk-free profit under the
//! model's terms (European options, and the given share price, interest rate
//! and dividend yield), not a side effect of a wide spread.

use crate::bsm::{Contract, Kind, MAX_PRICE};
use crate::error::EngineError;
use crate::implied::implied_vol;
use libm::exp;

pub const MAX_QUOTES: usize = 5000;

/// Problems with one quote. The numbers are part of the JavaScript interface.
pub mod flag {
    /// The bid is above the ask.
    pub const CROSSED: u32 = 1;
    /// Nobody is bidding, so the middle of the quote means little.
    pub const NO_BID: u32 = 1 << 1;
    /// The spread is over half the middle price, and over 0.25% of the share.
    pub const WIDE: u32 = 1 << 2;
    /// The same option is listed more than once.
    pub const DUPLICATE: u32 = 1 << 3;
    /// The ask is below the least the option can be worth.
    pub const BELOW_MINIMUM: u32 = 1 << 4;
    /// The bid is above the most the option can be worth.
    pub const ABOVE_MAXIMUM: u32 = 1 << 5;
    /// A better strike is for sale at a lower price.
    pub const ORDER: u32 = 1 << 6;
    /// Two strikes differ in price by more than the gap between them.
    pub const SPREAD: u32 = 1 << 7;
    /// A strike costs more than a mix of its neighbours that always pays more.
    pub const BUTTERFLY: u32 = 1 << 8;
    /// A call and a put with the same strike disagree with the share price.
    pub const PARITY: u32 = 1 << 9;
    /// No volatility can explain the middle price.
    pub const NO_VOL: u32 = 1 << 10;
}

/// Quotes with these problems are left out of comparisons with other quotes.
const UNUSABLE: u32 = flag::CROSSED | flag::DUPLICATE;

#[derive(Clone, Copy, Debug)]
pub struct Market {
    pub spot: f64,
    pub rate: f64,
    pub dividend: f64,
}

#[derive(Clone, Copy, Debug)]
pub struct Quote {
    pub kind: Kind,
    pub strike: f64,
    pub time: f64,
    pub bid: f64,
    pub ask: f64,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Check {
    pub bid_vol: Option<f64>,
    pub mid_vol: Option<f64>,
    pub ask_vol: Option<f64>,
    pub flags: u32,
    /// The other quotes involved in each kind of violation.
    pub order_with: Option<usize>,
    pub spread_with: Option<usize>,
    pub butterfly_with: Option<(usize, usize)>,
    pub parity_with: Option<usize>,
    /// Share price for delivery at expiry: from the inputs, and as implied by
    /// the calls and puts themselves (the middle value over all strikes).
    pub forward: f64,
    pub quoted_forward: Option<f64>,
}

pub fn check(market: &Market, quotes: &[Quote]) -> Result<Vec<Check>, EngineError> {
    if quotes.is_empty() || quotes.len() > MAX_QUOTES {
        return Err(EngineError::BadQuotes);
    }
    let contract = |q: &Quote| Contract {
        kind: q.kind,
        spot: market.spot,
        strike: q.strike,
        time: q.time,
        rate: market.rate,
        dividend: market.dividend,
        vol: 0.0,
    };
    for quote in quotes {
        contract(quote).validate()?;
        let usable = |price: f64| (0.0..=MAX_PRICE).contains(&price);
        if !usable(quote.bid) || !usable(quote.ask) || quote.ask == 0.0 {
            return Err(EngineError::BadPrice);
        }
        if quote.time == 0.0 {
            return Err(EngineError::Expired);
        }
    }
    let tolerance = 1e-9 * market.spot;
    let mut checks: Vec<Check> = quotes
        .iter()
        .map(|quote| check_alone(quote, &contract(quote), tolerance))
        .collect();

    // Sort by expiry, type and strike, so related quotes sit together.
    let mut order: Vec<usize> = (0..quotes.len()).collect();
    order.sort_by(|&a, &b| {
        let key = |i: usize| (quotes[i].time, quotes[i].kind.sign(), quotes[i].strike);
        key(a).partial_cmp(&key(b)).expect("quotes are finite")
    });
    for pair in order.windows(2) {
        let (a, b) = (&quotes[pair[0]], &quotes[pair[1]]);
        if (a.time, a.kind, a.strike) == (b.time, b.kind, b.strike) {
            pair.iter()
                .for_each(|&i| checks[i].flags |= flag::DUPLICATE);
        }
    }
    order.retain(|&i| checks[i].flags & UNUSABLE == 0);

    for expiry in order.chunk_by(|&a, &b| quotes[a].time == quotes[b].time) {
        let split = expiry.partition_point(|&i| quotes[i].kind == Kind::Put);
        let (puts, calls) = expiry.split_at(split);
        let discount = exp(-market.rate * quotes[expiry[0]].time);
        for side in [puts, calls] {
            // A price that is impossible on its own is already explained. Left
            // in, it would cast doubt on every healthy price around it.
            let possible: Vec<usize> = side
                .iter()
                .copied()
                .filter(|&i| checks[i].flags & (flag::BELOW_MINIMUM | flag::ABOVE_MAXIMUM) == 0)
                .collect();
            check_neighbours(quotes, &possible, discount, tolerance, &mut checks);
        }
        check_parity(
            quotes,
            puts,
            calls,
            &contract,
            discount,
            tolerance,
            &mut checks,
        );
    }
    // Every quote of an expiry shares its forward, usable or not.
    for i in 0..quotes.len() {
        if checks[i].quoted_forward.is_none() {
            checks[i].quoted_forward = order
                .iter()
                .find(|&&j| quotes[j].time == quotes[i].time)
                .and_then(|&j| checks[j].quoted_forward);
        }
    }
    Ok(checks)
}

/// Everything that can be said about a quote without looking at the others.
fn check_alone(quote: &Quote, contract: &Contract, tolerance: f64) -> Check {
    let (spot_pv, strike_pv) = (contract.spot_pv(), contract.strike_pv());
    let least = (quote.kind.sign() * (spot_pv - strike_pv)).max(0.0);
    let most = match quote.kind {
        Kind::Call => spot_pv,
        Kind::Put => strike_pv,
    };
    let mid = 0.5 * (quote.bid + quote.ask);
    let spread = quote.ask - quote.bid;
    let vol = |price: f64| implied_vol(contract, price).ok().map(|v| v.vol);

    let mut flags = 0;
    let mut raise = |condition: bool, name: u32| flags |= if condition { name } else { 0 };
    let (crossed, no_bid) = (spread < 0.0, quote.bid == 0.0);
    raise(crossed, flag::CROSSED);
    raise(no_bid, flag::NO_BID);
    raise(
        !no_bid && spread > 0.5 * mid && spread > 0.0025 * contract.spot,
        flag::WIDE,
    );
    raise(quote.ask < least - tolerance, flag::BELOW_MINIMUM);
    raise(quote.bid > most + tolerance, flag::ABOVE_MAXIMUM);
    // The middle of a crossed or one-sided quote is not a price.
    let mid_vol = if crossed || no_bid { None } else { vol(mid) };
    raise(!crossed && !no_bid && mid_vol.is_none(), flag::NO_VOL);
    Check {
        bid_vol: if no_bid { None } else { vol(quote.bid) },
        mid_vol,
        ask_vol: vol(quote.ask),
        flags,
        forward: spot_pv / exp(-contract.rate * contract.time),
        ..Check::default()
    }
}

/// Compares quotes of one type and expiry, sorted by strike.
fn check_neighbours(
    quotes: &[Quote],
    side: &[usize],
    discount: f64,
    tolerance: f64,
    checks: &mut [Check],
) {
    let Some(&first) = side.first() else { return };
    let sign = quotes[first].kind.sign();

    // Walk from the most valuable strike to the least: up for calls, down for
    // puts. Remembering the best price so far compares every pair in one pass.
    let walk: Vec<usize> = if sign > 0.0 {
        side.to_vec()
    } else {
        side.iter().rev().copied().collect()
    };
    let worth = |i: usize, price: f64| price + sign * quotes[i].strike * discount;
    let (mut cheapest, mut dearest) = (walk[0], walk[0]);
    for &i in &walk[1..] {
        let quote = &quotes[i];
        if quotes[cheapest].ask < quote.bid - tolerance {
            for (a, b) in [(i, cheapest), (cheapest, i)] {
                checks[a].flags |= flag::ORDER;
                checks[a].order_with = Some(b);
            }
        }
        if worth(dearest, quotes[dearest].bid) > worth(i, quote.ask) + tolerance {
            for (a, b) in [(i, dearest), (dearest, i)] {
                checks[a].flags |= flag::SPREAD;
                checks[a].spread_with = Some(b);
            }
        }
        if quote.ask < quotes[cheapest].ask {
            cheapest = i;
        }
        if worth(i, quote.bid) > worth(dearest, quotes[dearest].bid) {
            dearest = i;
        }
    }

    // The cheapest way to own a mix of two strikes that always pays at least as
    // much as the one between them is the lower hull of the asks. So one hull
    // answers for every possible pair of neighbours.
    let point = |i: usize| (quotes[i].strike, quotes[i].ask);
    let mut hull: Vec<usize> = Vec::new();
    for &i in side {
        while let [.., a, b] = hull[..] {
            let ((xa, ya), (xb, yb), (xi, yi)) = (point(a), point(b), point(i));
            if (yb - ya) * (xi - xa) < (yi - ya) * (xb - xa) {
                break;
            }
            hull.pop();
        }
        hull.push(i);
    }
    for edge in hull.windows(2) {
        let ((xa, ya), (xb, yb)) = (point(edge[0]), point(edge[1]));
        for &i in side {
            let quote = &quotes[i];
            if quote.strike <= xa || quote.strike >= xb {
                continue;
            }
            let mix = ya + (yb - ya) * (quote.strike - xa) / (xb - xa);
            if mix < quote.bid - tolerance {
                checks[i].flags |= flag::BUTTERFLY;
                checks[i].butterfly_with = Some((edge[0], edge[1]));
            }
        }
    }
}

/// Buying a call and selling the put with the same strike is the same as
/// agreeing now to buy the share at that price, so the prices must match.
fn check_parity(
    quotes: &[Quote],
    puts: &[usize],
    calls: &[usize],
    contract: &impl Fn(&Quote) -> Contract,
    discount: f64,
    tolerance: f64,
    checks: &mut [Check],
) {
    let mut forwards = Vec::new();
    for &c in calls {
        let (call, strike) = (&quotes[c], quotes[c].strike);
        let Ok(at) = puts.binary_search_by(|&p| quotes[p].strike.total_cmp(&strike)) else {
            continue;
        };
        let p = puts[at];
        let put = &quotes[p];
        let option = contract(call);
        let fair = option.spot_pv() - option.strike_pv();
        let sell = call.bid - put.ask > fair + tolerance;
        let buy = call.ask - put.bid < fair - tolerance;
        if sell || buy {
            for (a, b) in [(c, p), (p, c)] {
                checks[a].flags |= flag::PARITY;
                checks[a].parity_with = Some(b);
            }
        }
        if call.bid > 0.0 && put.bid > 0.0 {
            let gap = 0.5 * (call.bid + call.ask - put.bid - put.ask);
            forwards.push(strike + gap / discount);
        }
    }
    forwards.sort_by(f64::total_cmp);
    let middle = forwards.get(forwards.len() / 2).copied();
    for &i in puts.iter().chain(calls) {
        checks[i].quoted_forward = middle;
    }
}
