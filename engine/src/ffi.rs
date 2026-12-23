//! The JavaScript boundary.
//!
//! WebAssembly functions can only pass numbers, so each call reads its inputs
//! from one block of `f64`s and writes its results to another. JavaScript
//! allocates both with `alloc_f64` and must release them with `free_f64`.
//! Every call returns 0, or an `EngineError` code. The layouts are mirrored in
//! `src/engine/engine.ts`.

use crate::american::price_american;
use crate::bsm::{Contract, Kind, greeks, price};
use crate::error::EngineError;
use crate::implied::implied_vol;
use crate::normal::cdf;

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
