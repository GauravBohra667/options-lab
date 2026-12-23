"""Makes the synthetic options chain that ships with the app.

Every price is made up: Black-Scholes-Merton values on a chosen smile, rounded
outwards to a bid and an ask. Six faults are then planted, so the app has
something to find. A test checks that it finds those and nothing else.

Run: py scripts/sample_chain.py
"""

from math import erf, exp, floor, ceil, log, sqrt
from pathlib import Path

SPOT, RATE, DIVIDEND = 100.0, 0.04, 0.01
STRIKES = {
    30: [85, 87.5, 90, 92.5, 95, 97.5, 100, 102.5, 105, 107.5, 110, 112.5, 115],
    91: [75, 80, 85, 90, 95, 100, 105, 110, 115, 120, 125],
    182: [70, 75, 80, 85, 90, 95, 100, 105, 110, 115, 120, 125, 130, 135],
}


def smile(strike, time):
    """A steep left side and a gentle right one, flatter for later expiries."""
    x = log(strike / (SPOT * exp((RATE - DIVIDEND) * time))) / sqrt(time)
    return 0.21 - 0.09 * x + 0.11 * x * x


def value(kind, strike, time):
    vol = smile(strike, time)
    d1 = (log(SPOT / strike) + (RATE - DIVIDEND + vol * vol / 2) * time) / (vol * sqrt(time))
    normal = lambda z: 0.5 * (1 + erf(z / sqrt(2)))
    sign = 1 if kind == "call" else -1
    return sign * (
        SPOT * exp(-DIVIDEND * time) * normal(sign * d1)
        - strike * exp(-RATE * time) * normal(sign * (d1 - vol * sqrt(time)))
    )


rows = {}
for days, strikes in STRIKES.items():
    for strike in strikes:
        for kind in ("call", "put"):
            fair = value(kind, strike, days / 365)
            half = 0.01 + 0.012 * fair
            bid = max(0, floor((fair - half) * 100)) / 100
            rows[days, kind, strike] = [bid, ceil((fair + half) * 100) / 100]


def shift(key, amount):
    rows[key] = [round(price + amount, 2) for price in rows[key]]


# The planted faults.
rows[30, "call", 105].reverse()  # bid above ask
rows[30, "put", 87.5] = [0.05, 0.95]  # spread too wide to mean much
shift((91, "call", 110), 3.40)  # old price: dearer than the 105 call
shift((182, "put", 85), 0.45)  # bulge: dearer than a mix of its neighbours
shift((182, "call", 70), -2.40)  # below its minimum value
repeated = (91, "put", 95)  # listed twice

lines = [
    "# SYNTHETIC SAMPLE. Made-up prices with planted mistakes. Not market data.",
    "type,strike,days,bid,ask,underlying",
]
for (days, kind, strike), (bid, ask) in rows.items():
    line = f"{kind},{strike:g},{days},{bid:.2f},{ask:.2f},{SPOT:g}"
    lines += [line, line] if (days, kind, strike) == repeated else [line]

target = Path(__file__).parent.parent / "src" / "smile" / "synthetic-sample.csv"
target.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
print(f"Wrote {len(lines) - 2} quotes to {target.name}")
