//! The standard normal distribution.

use core::f64::consts::FRAC_1_SQRT_2;

const INV_SQRT_TAU: f64 = 0.398_942_280_401_432_7;

/// Probability density.
pub fn pdf(x: f64) -> f64 {
    INV_SQRT_TAU * libm::exp(-0.5 * x * x)
}

/// Cumulative probability. Built on `erfc`, which keeps full relative accuracy
/// in the lower tail, where `1 - cdf(-x)` would round to zero.
pub fn cdf(x: f64) -> f64 {
    0.5 * libm::erfc(-x * FRAC_1_SQRT_2)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_known_values() {
        assert_eq!(cdf(0.0), 0.5);
        assert!((cdf(1.0) - 0.841_344_746_068_542_9).abs() < 1e-15);
        assert!((cdf(1.959_963_984_540_054) - 0.975).abs() < 1e-15);
        // Far tail: relative accuracy, not just absolute.
        let tail = 7.619_853_024_160_527e-24;
        assert!((cdf(-10.0) / tail - 1.0).abs() < 1e-12);
    }

    #[test]
    fn handles_infinities() {
        assert_eq!(cdf(f64::INFINITY), 1.0);
        assert_eq!(cdf(f64::NEG_INFINITY), 0.0);
        assert_eq!(pdf(f64::INFINITY), 0.0);
    }
}
