/// Everything that can go wrong. The numbers are part of the JavaScript
/// interface (`src/engine/protocol.ts`), so never reuse or renumber them.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(i32)]
pub enum EngineError {
    /// An input was NaN or infinite.
    NotFinite = 1,
    /// Spot price must be above zero and at most `MAX_PRICE`.
    BadSpot = 2,
    /// Strike price must be above zero and at most `MAX_PRICE`.
    BadStrike = 3,
    /// Time to expiry must be between 0 and `MAX_YEARS`.
    BadTime = 4,
    /// Volatility must be between 0 and `MAX_VOL`.
    BadVol = 5,
    /// Interest rate or dividend yield outside -100% to +100%.
    BadRate = 6,
    /// Tree or hedging steps must be between 1 and 5,000.
    BadSteps = 7,
    /// A position needs between 1 and `MAX_LEGS` legs.
    BadLegs = 8,
    /// Quantities and the contract multiplier must be above zero, up to a million.
    BadQuantity = 9,
    /// Market price is not a positive number.
    BadPrice = 10,
    /// Market price is below the no-arbitrage minimum.
    PriceTooLow = 11,
    /// Market price is at or above the no-arbitrage maximum.
    PriceTooHigh = 12,
    /// The option has expired, so its price holds no volatility information.
    Expired = 13,
    /// The price has no measurable time value, so many volatilities fit it.
    NoTimeValue = 14,
    /// The price would need a volatility above `MAX_VOL`.
    VolAboveLimit = 15,
    /// A trading cost must be between 0% and 100% of the trade.
    BadCost = 16,
    /// Simulated path counts must be even, increasing, and from 6 to `MAX_PATHS`.
    BadPaths = 17,
    /// A chain needs between 1 and `MAX_QUOTES` quotes.
    BadQuotes = 18,
    /// Jumps too frequent, or an average or spread outside the limits.
    BadJumps = 19,
}
