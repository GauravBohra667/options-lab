//! Option pricing engine for Options Lab.
//!
//! The modules hold plain Rust with no knowledge of the browser. `ffi` is the
//! only place that touches raw memory: it exposes them to JavaScript.
//!
//! Units inside the engine: time in years, rates and volatility as decimals
//! (0.2 is 20%), rates continuously compounded, and Greeks as raw partial
//! derivatives. The interface converts these into friendlier units.

pub mod american;
pub mod bsm;
pub mod chain;
pub mod error;
pub mod ffi;
pub mod hedge;
pub mod implied;
pub mod merton;
pub mod montecarlo;
pub mod normal;
pub mod position;
pub mod random;

pub use american::{AmericanResult, price_american};
pub use bsm::{Contract, Greeks, Kind, greeks, price};
pub use error::EngineError;
pub use hedge::{Hedge, Moment, Outcome};
pub use implied::{ImpliedVol, implied_vol};
pub use merton::{Jumps, price_with_jumps};
pub use position::{Instrument, Leg, Position, Scenario, Summary, Valuation};
