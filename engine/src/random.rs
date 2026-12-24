//! Repeatable random numbers. The same seed and path always give the same
//! prices, on any computer.

use core::f64::consts::TAU;
use libm::{cos, log, sin, sqrt};

/// SplitMix64 (Steele, Lea and Flood, 2014). Used only to spread seeds out.
struct SplitMix64(u64);

impl SplitMix64 {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }
}

/// xoshiro256++ (Blackman and Vigna, 2019), with normal draws on top.
pub struct Random {
    state: [u64; 4],
    /// Normals are made in pairs. This holds the second one.
    spare: Option<f64>,
}

impl Random {
    /// A separate stream for each path, so any one path can be replayed
    /// without generating the paths before it.
    pub fn new(seed: u64, path: u64) -> Self {
        let start = SplitMix64(seed).next();
        let mut mixer = SplitMix64(start.wrapping_add(path.wrapping_mul(0xd134_2543_de82_ef95)));
        Self {
            state: core::array::from_fn(|_| mixer.next()),
            spare: None,
        }
    }

    fn next(&mut self) -> u64 {
        let s = &mut self.state;
        let result = s[0].wrapping_add(s[3]).rotate_left(23).wrapping_add(s[0]);
        let t = s[1] << 17;
        s[2] ^= s[0];
        s[3] ^= s[1];
        s[1] ^= s[2];
        s[0] ^= s[3];
        s[2] ^= t;
        s[3] = s[3].rotate_left(45);
        result
    }

    /// Above 0 and up to 1, so its logarithm is always finite.
    fn uniform(&mut self) -> f64 {
        ((self.next() >> 11) + 1) as f64 / (1_u64 << 53) as f64
    }

    /// The wait until the next of a series of random events, where one unit is
    /// the average wait.
    pub fn wait(&mut self) -> f64 {
        -log(self.uniform())
    }

    /// A standard normal draw, by the Box-Muller method.
    pub fn normal(&mut self) -> f64 {
        if let Some(spare) = self.spare.take() {
            return spare;
        }
        let radius = sqrt(-2.0 * log(self.uniform()));
        let angle = TAU * self.uniform();
        self.spare = Some(radius * sin(angle));
        radius * cos(angle)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_the_published_generators() {
        // Reference outputs from the authors' C code.
        let mut split = SplitMix64(1_234_567);
        let first: [u64; 3] = core::array::from_fn(|_| split.next());
        assert_eq!(
            first,
            [
                6_457_827_717_110_365_317,
                3_203_168_211_198_807_973,
                9_817_491_932_198_370_423
            ]
        );
        let mut random = Random {
            state: [1, 2, 3, 4],
            spare: None,
        };
        let first: [u64; 4] = core::array::from_fn(|_| random.next());
        assert_eq!(
            first,
            [
                41_943_041,
                58_720_359,
                3_588_806_011_781_223,
                3_591_011_842_654_386
            ]
        );
    }

    #[test]
    fn normals_have_the_right_shape() {
        // Many short streams, as the simulator uses them.
        let (paths, draws) = (20_000, 50);
        let mut sums = [0.0; 4];
        for path in 0..paths {
            let mut random = Random::new(7, path);
            for _ in 0..draws {
                let x = random.normal();
                (1..=4).for_each(|power| sums[power - 1] += x.powi(power as i32));
            }
        }
        let count = (paths * draws) as f64;
        // Each allowance is about four standard errors.
        for (sum, (expected, spread)) in
            sums.iter()
                .zip([(0.0, 1.0), (1.0, 2.0), (0.0, 15.0), (3.0, 96.0)])
        {
            let error = (sum / count - expected).abs();
            assert!(error < 4.0 * sqrt(spread / count), "{error}");
        }
    }
}
