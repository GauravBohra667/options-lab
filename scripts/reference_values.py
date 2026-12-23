"""Independent high-precision Black-Scholes-Merton values for the engine tests.

Uses only Python's standard `decimal` module at 60 digits, and shares no code
with the Rust engine. Run `py scripts/reference_values.py` to regenerate
engine/tests/reference_values.csv.
"""

from decimal import Decimal as D, getcontext
from pathlib import Path

getcontext().prec = 60
PI = D("3.14159265358979323846264338327950288419716939937510582097494459")


def pdf(x):
    return (-x * x / 2).exp() / (2 * PI).sqrt()


def cdf(x):
    """Taylor series for moderate x, continued fraction in the tails."""
    if x < 0:
        return upper_tail(-x) if x < -6 else 1 - cdf(-x)
    if x > 6:
        return 1 - upper_tail(x)
    term = total = x
    n = 1
    while abs(term) > D(10) ** -58:
        term *= x * x / (2 * n + 1)
        total += term
        n += 1
    return D("0.5") + pdf(x) * total


def upper_tail(x):
    fraction = x
    for k in range(400, 0, -1):
        fraction = x + D(k) / fraction
    return pdf(x) / fraction


def value(kind, s, k, t, r, q, v):
    sign = 1 if kind == "call" else -1
    root = t.sqrt()
    d1 = ((s / k).ln() + (r - q + v * v / 2) * t) / (v * root)
    d2 = d1 - v * root
    sp, kp = s * (-q * t).exp(), k * (-r * t).exp()
    n1, n2 = cdf(sign * d1), cdf(sign * d2)
    return [
        sign * (sp * n1 - kp * n2),
        sign * (-q * t).exp() * n1,
        sp * pdf(d1) / (s * s * v * root),
        sp * pdf(d1) * root,
        sign * (q * sp * n1 - r * kp * n2) - sp * pdf(d1) * v / (2 * root),
        sign * t * kp * n2,
    ]


rows = ["kind,spot,strike,time,rate,dividend,vol,price,delta,gamma,vega,theta,rho"]
for kind in ("call", "put"):
    for strike in ("50", "80", "100", "120", "200"):
        for time in ("0.01", "0.25", "2"):
            for rate, dividend in (("0.05", "0"), ("0.03", "0.06"), ("-0.01", "0.02")):
                for vol in ("0.05", "0.2", "0.9"):
                    args = ("100", strike, time, rate, dividend, vol)
                    out = value(kind, *map(D, args))
                    rows.append(",".join([kind, *args, *(f"{x:.20e}" for x in out)]))

path = Path(__file__).parent.parent / "engine" / "tests" / "reference_values.csv"
path.write_text("\n".join(rows) + "\n", newline="\n")
print(f"{len(rows) - 1} rows")
