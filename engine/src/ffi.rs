//! The JavaScript boundary.
//!
//! WebAssembly functions can only pass numbers, so each call reads its inputs
//! from one block of `f64`s and writes its results to another. JavaScript
//! allocates both with `alloc_f64` and must release them with `free_f64`.
//! Every call returns 0, or an `EngineError` code. The layouts are mirrored in
//! `src/engine/engine.ts`.

use crate::american::price_american;
use crate::bsm::{Contract, Kind, greeks, price};
use crate::chain::{Market, Quote, check};
use crate::error::EngineError;
use crate::hedge::{Hedge, Moment};
use crate::implied::implied_vol;
use crate::merton::{Jumps, price_with_jumps};
use crate::montecarlo::simulate;
use crate::normal::cdf;
use crate::position::{Instrument, Leg, MAX_LEGS, Position, Scenario};

/// kind (0 call, 1 put), spot, strike, time, rate, dividend, vol
const OPTION_LEN: usize = 7;

#[unsafe(no_mangle)]
pub extern "C" fn alloc_f64(len: usize) -> *mut f64 {
    Box::into_raw(vec![0.0_f64; len].into_boxed_slice()).cast()
}

/// # Safety
/// `ptr` and `len` must come from one earlier `alloc_f64(len)` call, and the
/// block must not have been freed already.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn free_f64(ptr: *mut f64, len: usize) {
    drop(unsafe { Box::from_raw(core::ptr::slice_from_raw_parts_mut(ptr, len)) });
}

/// # Safety
/// `ptr` must be valid for reading `len` values.
unsafe fn read<'a>(ptr: *const f64, len: usize) -> &'a [f64] {
    unsafe { core::slice::from_raw_parts(ptr, len) }
}

/// # Safety
/// `ptr` must be valid for writing `len` values, and not overlap the inputs.
unsafe fn write<'a>(ptr: *mut f64, len: usize) -> &'a mut [f64] {
    unsafe { core::slice::from_raw_parts_mut(ptr, len) }
}

fn parse(input: &[f64]) -> Contract {
    Contract {
        kind: if input[0] == 0.0 {
            Kind::Call
        } else {
            Kind::Put
        },
        spot: input[1],
        strike: input[2],
        time: input[3],
        rate: input[4],
        dividend: input[5],
        vol: input[6],
    }
}

fn status(result: Result<(), EngineError>) -> i32 {
    match result {
        Ok(()) => 0,
        Err(error) => error as i32,
    }
}

/// Output: price, delta, gamma, vega, theta, rho, d1, d2, N(d1), N(d2).
///
/// # Safety
/// `input` must hold 7 values and `output` have room for 10.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn european(input: *const f64, output: *mut f64) -> i32 {
    let (input, output) = unsafe { (read(input, OPTION_LEN), write(output, 10)) };
    status(greeks(&parse(input)).map(|g| {
        output.copy_from_slice(&[
            g.price,
            g.delta,
            g.gamma,
            g.vega,
            g.theta,
            g.rho,
            g.d1,
            g.d2,
            cdf(g.d1),
            cdf(g.d2),
        ]);
    }))
}

/// Input: the option, then the number of steps. Output: price, european,
/// premium, tree american, tree european, exercise now (0/1), forward tree (0/1).
///
/// # Safety
/// `input` must hold 8 values and `output` have room for 7.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn american(input: *const f64, output: *mut f64) -> i32 {
    let (input, output) = unsafe { (read(input, OPTION_LEN + 1), write(output, 7)) };
    status(
        price_american(&parse(input), input[OPTION_LEN] as usize).map(|a| {
            output.copy_from_slice(&[
                a.price,
                a.european,
                a.premium,
                a.tree_american,
                a.tree_european,
                f64::from(u8::from(a.exercise_now)),
                f64::from(u8::from(a.used_forward_tree)),
            ]);
        }),
    )
}

/// Input: the option (its vol is ignored), then the market price. Output: vol,
/// Newton steps, bisection steps, residual, vega.
///
/// # Safety
/// `input` must hold 8 values and `output` have room for 5.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn solve_vol(input: *const f64, output: *mut f64) -> i32 {
    let (input, output) = unsafe { (read(input, OPTION_LEN + 1), write(output, 5)) };
    status(implied_vol(&parse(input), input[OPTION_LEN]).map(|v| {
        output.copy_from_slice(&[
            v.vol,
            f64::from(v.newton_steps),
            f64::from(v.bisection_steps),
            v.residual,
            v.vega,
        ]);
    }))
}

/// Prices one option at many spot prices, for charts. Input: the option (its
/// spot is ignored), steps (0 for European), then `count` spots. Output:
/// `count` prices.
///
/// # Safety
/// `input` must hold 8 + `count` values and `output` have room for `count`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn price_curve(input: *const f64, output: *mut f64, count: usize) -> i32 {
    let (input, output) = unsafe { (read(input, OPTION_LEN + 1 + count), write(output, count)) };
    let option = parse(input);
    let steps = input[OPTION_LEN] as usize;
    let spots = &input[OPTION_LEN + 1..];
    status(spots.iter().zip(output).try_for_each(|(&spot, out)| {
        let option = Contract { spot, ..option };
        *out = if steps == 0 {
            price(&option)?
        } else {
            price_american(&option, steps)?.price
        };
        Ok(())
    }))
}

/// spot, time, rate, dividend, multiplier, leg count, then `MAX_LEGS` legs of
/// 5 values each: instrument (0 call, 1 put, 2 stock), signed quantity, strike,
/// vol, entry price (NaN for the model price). Unused legs are ignored.
const LEG_LEN: usize = 5;
const POSITION_LEN: usize = 6 + LEG_LEN * MAX_LEGS;

/// At most one break-even per bend: `MAX_LEGS` strikes, a price of zero, and
/// one beyond the last strike.
const MAX_EDGES: usize = MAX_LEGS + 2;
const SUMMARY_LEN: usize = 5 + 2 * MAX_LEGS + 3 * MAX_EDGES + 6;

fn parse_position(input: &[f64]) -> Position {
    let count = (input[5].max(0.0) as usize).min(MAX_LEGS);
    Position {
        spot: input[0],
        time: input[1],
        rate: input[2],
        dividend: input[3],
        multiplier: input[4],
        legs: input[6..]
            .as_chunks::<LEG_LEN>()
            .0
            .iter()
            .take(count)
            .map(|&[instrument, quantity, strike, vol, entry]| Leg {
                instrument: match instrument {
                    0.0 => Instrument::Option(Kind::Call),
                    1.0 => Instrument::Option(Kind::Put),
                    _ => Instrument::Stock,
                },
                quantity,
                strike,
                vol,
                entry: (!entry.is_nan()).then_some(entry),
            })
            .collect(),
    }
}

/// Input: the position, then the scenario's spot, time and vol shift. Output:
/// cost, max profit, min profit, break-even count, profit range count; then
/// fixed-size blocks of entries, leg values, break-evens, range starts, range
/// ends; then profit, delta, gamma, vega, theta, rho in the scenario.
///
/// # Safety
/// `input` must hold 39 values and `output` have room for 47.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn position_summary(input: *const f64, output: *mut f64) -> i32 {
    let (input, output) = unsafe { (read(input, POSITION_LEN + 3), write(output, SUMMARY_LEN)) };
    let position = parse_position(input);
    let [spot, time, vol_shift] = [0, 1, 2].map(|i| input[POSITION_LEN + i]);
    let scenario = Scenario {
        spot,
        time,
        vol_shift,
    };
    status(position.summary().and_then(|summary| {
        let valued = position.value(&scenario)?;
        let ranges = &summary.profit_ranges;
        output.fill(0.0);
        output[..5].copy_from_slice(&[
            summary.cost,
            summary.max_profit,
            summary.min_profit,
            summary.break_evens.len() as f64,
            ranges.len() as f64,
        ]);
        let mut rest = &mut output[5..];
        let mut block = |size: usize, values: &mut dyn Iterator<Item = f64>| {
            let (now, later) = core::mem::take(&mut rest).split_at_mut(size);
            now.iter_mut().zip(values).for_each(|(slot, v)| *slot = v);
            rest = later;
        };
        block(MAX_LEGS, &mut summary.entries.iter().copied());
        block(MAX_LEGS, &mut valued.leg_values.iter().copied());
        block(MAX_EDGES, &mut summary.break_evens.iter().copied());
        block(MAX_EDGES, &mut ranges.iter().map(|r| r.0));
        block(MAX_EDGES, &mut ranges.iter().map(|r| r.1));
        let g = valued.greeks;
        block(
            6,
            &mut [valued.profit, g.delta, g.gamma, g.vega, g.theta, g.rho].into_iter(),
        );
        Ok(())
    }))
}

/// Input: the position, vol shift, number of times, then the times and the
/// spots. Output: `count` profits, all spots for the first time, then the next.
///
/// # Safety
/// `input` must hold 38 values, plus the times, plus `count / times` spots.
/// `output` must have room for `count`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn position_grid(input: *const f64, output: *mut f64, count: usize) -> i32 {
    let head = unsafe { read(input, POSITION_LEN + 2) };
    let times = head[POSITION_LEN + 1] as usize;
    if times == 0 {
        return EngineError::NotFinite as i32;
    }
    let spots = count / times;
    let input = unsafe { read(input, POSITION_LEN + 2 + times + spots) };
    let output = unsafe { write(output, count) };
    let (times, spots) = input[POSITION_LEN + 2..].split_at(times);
    status(parse_position(input).profit_grid(times, spots, input[POSITION_LEN], output))
}

/// The option (its vol is the implied one), then quantity, realised vol, drift,
/// steps, steps between hedges, cost, jumps a year, their average size and
/// spread, seed and path number.
const HEDGE_LEN: usize = OPTION_LEN + 11;
const PARTS: usize = 9;
/// One moment on a path: spot, shares, profit, jumps so far, then the parts.
const ROW: usize = 4 + PARTS;

fn parse_hedge(input: &[f64]) -> (Hedge, u64, u64) {
    let rest = &input[OPTION_LEN..];
    let hedge = Hedge {
        option: parse(input),
        quantity: rest[0],
        realised: rest[1],
        drift: rest[2],
        steps: rest[3] as usize,
        hedge_every: rest[4] as usize,
        cost: rest[5],
        jumps: Jumps {
            rate: rest[6],
            mean: rest[7],
            spread: rest[8],
        },
    };
    (hedge, rest[9] as u64, rest[10] as u64)
}

fn parts(m: &Moment) -> [f64; PARTS] {
    [
        m.option_delta,
        m.hedge_delta,
        m.gamma,
        m.theta,
        m.jump,
        m.interest,
        m.dividends,
        m.costs,
        m.remainder,
    ]
}

/// Follows one path. Output: trades, the volatility this path showed, the
/// option's price at implied volatility, and its price at realised volatility
/// with jumps; then a row for the start and each step.
///
/// # Safety
/// `input` must hold 18 values and `output` have room for `count`, which must
/// be 4 + 13 * (steps + 1).
#[unsafe(no_mangle)]
pub unsafe extern "C" fn hedge_path(input: *const f64, output: *mut f64, count: usize) -> i32 {
    let (input, output) = unsafe { (read(input, HEDGE_LEN), write(output, count)) };
    let (hedge, seed, path) = parse_hedge(input);
    status(hedge.validate().and_then(|()| {
        if count != 4 + ROW * (hedge.steps + 1) {
            return Err(EngineError::BadSteps);
        }
        let (head, rows) = output.split_at_mut(4);
        let mut rows = rows.as_chunks_mut::<ROW>().0.iter_mut();
        let outcome = hedge.run(hedge.prices(seed, path), |m| {
            if let Some(row) = rows.next() {
                row[..4].copy_from_slice(&[m.spot, m.shares, m.profit, f64::from(m.jumps)]);
                row[4..].copy_from_slice(&parts(m));
            }
        });
        let fair = Contract {
            vol: hedge.realised,
            ..hedge.option
        };
        head.copy_from_slice(&[
            outcome.trades as f64,
            outcome.realised,
            price(&hedge.option)?,
            price_with_jumps(&fair, &hedge.jumps)?,
        ]);
        Ok(())
    }))
}

/// Follows many paths, numbered upwards from the one given. Output: the 9 parts
/// of the profit, each summed over all paths, then the final profit of each, then
/// how many times each jumped.
///
/// # Safety
/// `input` must hold 18 values and `output` have room for `count`, which must
/// be 9 + 2 * the number of paths.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn hedge_batch(input: *const f64, output: *mut f64, count: usize) -> i32 {
    let (input, output) = unsafe { (read(input, HEDGE_LEN), write(output, count)) };
    let (hedge, seed, first) = parse_hedge(input);
    status(hedge.validate().map(|()| {
        let (sums, profits) = output.split_at_mut(PARTS);
        let (profits, jumps) = profits.split_at_mut(profits.len() / 2);
        sums.fill(0.0);
        for ((path, profit), jumps) in (first..).zip(profits).zip(jumps) {
            let last = hedge.outcome(seed, path).last;
            *profit = last.profit;
            *jumps = f64::from(last.jumps);
            sums.iter_mut().zip(parts(&last)).for_each(|(s, p)| *s += p);
        }
    }))
}

/// Input: the option, seed, then the path counts to report at. Output, for each
/// count: price and standard error of the plain, antithetic, control variate
/// and combined estimates.
///
/// # Safety
/// `input` must hold 8 + `count` / 8 values and `output` have room for `count`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn monte_carlo(input: *const f64, output: *mut f64, count: usize) -> i32 {
    let input = unsafe { read(input, OPTION_LEN + 1 + count / 8) };
    let output = unsafe { write(output, count) };
    let checkpoints: Vec<usize> = input[OPTION_LEN + 1..]
        .iter()
        .map(|&n| n as usize)
        .collect();
    status(
        simulate(&parse(input), input[OPTION_LEN] as u64, &checkpoints).map(|results| {
            for (row, r) in output.as_chunks_mut::<8>().0.iter_mut().zip(results) {
                let all = [r.plain, r.antithetic, r.control, r.both];
                for (pair, e) in row.as_chunks_mut::<2>().0.iter_mut().zip(all) {
                    *pair = [e.price, e.standard_error];
                }
            }
        }),
    )
}

/// Input: spot, rate, dividend, then 5 values for each quote: kind, strike,
/// time, bid, ask. Output for each quote: vol at the bid, middle and ask;
/// flags; the partners in an order, spread, butterfly (two) and parity
/// violation; the forward price, and the one the quotes imply. Missing values
/// are NaN.
///
/// # Safety
/// `input` must hold 3 + 5 * `count` / 11 values and `output` have room for
/// `count`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn check_chain(input: *const f64, output: *mut f64, count: usize) -> i32 {
    let input = unsafe { read(input, 3 + 5 * (count / 11)) };
    let output = unsafe { write(output, count) };
    let market = Market {
        spot: input[0],
        rate: input[1],
        dividend: input[2],
    };
    let quotes: Vec<Quote> = input[3..]
        .as_chunks::<5>()
        .0
        .iter()
        .map(|&[kind, strike, time, bid, ask]| Quote {
            kind: if kind == 0.0 { Kind::Call } else { Kind::Put },
            strike,
            time,
            bid,
            ask,
        })
        .collect();
    let index = |i: Option<usize>| i.map_or(f64::NAN, |i| i as f64);
    status(check(&market, &quotes).map(|checks| {
        for (row, c) in output.as_chunks_mut::<11>().0.iter_mut().zip(checks) {
            *row = [
                c.bid_vol.unwrap_or(f64::NAN),
                c.mid_vol.unwrap_or(f64::NAN),
                c.ask_vol.unwrap_or(f64::NAN),
                f64::from(c.flags),
                index(c.order_with),
                index(c.spread_with),
                index(c.butterfly_with.map(|b| b.0)),
                index(c.butterfly_with.map(|b| b.1)),
                index(c.parity_with),
                c.forward,
                c.quoted_forward.unwrap_or(f64::NAN),
            ];
        }
    }))
}
