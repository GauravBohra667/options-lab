import { useId, useState } from 'react'
import type { TermKey } from '../lib/glossary'
import { Term } from './Term'

interface Props {
  label: string
  term: TermKey
  value: number
  /** Limits for typing. */
  min: number
  max: number
  /** A narrower, more useful range for the slider. */
  slider?: { min: number; max: number; step: number }
  /** Only accept whole numbers. */
  whole?: boolean
  /** Label above the box, for tight spaces. */
  stacked?: boolean
  prefix?: string
  suffix?: string
  onChange(value: number): void
}

/** A number box with an optional slider. Bad input is explained, not applied. */
export function NumberField({ label, term, value, min, max, slider, whole = false, stacked = false, prefix, suffix, onChange }: Props) {
  const id = useId()
  // Text being typed. Null when the box simply shows `value`.
  const [draft, setDraft] = useState<string | null>(null)
  const problem = draft === null ? null : check(draft, min, max, whole)

  function edit(text: string) {
    setDraft(text)
    if (check(text, min, max, whole) === null) onChange(parse(text))
  }

  return (
    <div className={stacked ? 'field field-stacked' : 'field'}>
      <div className="field-head">
        <span className="field-label">
          <label htmlFor={id} className="visually-hidden">
            {label}
          </label>
          <Term name={term}>{label}</Term>
        </span>
        <span className={`box${problem ? ' box-bad' : ''}`}>
          {prefix && <span aria-hidden="true">{prefix}</span>}
          <input
            id={id}
            inputMode="decimal"
            autoComplete="off"
            value={draft ?? String(value)}
            aria-invalid={problem !== null}
            aria-describedby={problem ? `${id}-problem` : undefined}
            onChange={(event) => edit(event.target.value)}
            onFocus={(event) => event.target.select()}
            onBlur={() => setDraft(null)}
            onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
          />
          {suffix && <span aria-hidden="true">{suffix}</span>}
        </span>
      </div>
      {slider && (
        <input
          type="range"
          aria-label={`${label} slider`}
          min={slider.min}
          max={slider.max}
          disabled={slider.max <= slider.min}
          step={slider.step}
          value={Math.min(slider.max, Math.max(slider.min, value))}
          style={{ '--fill': `${fillPercent(value, slider)}%` } as React.CSSProperties}
          onChange={(event) => {
            setDraft(null)
            onChange(Number(event.target.value))
          }}
        />
      )}
      {problem && (
        <p id={`${id}-problem`} className="problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  )
}

function parse(text: string): number {
  const clean = text.replace(/[,\s]/g, '').replace('\u2212', '-')
  return clean === '' ? NaN : Number(clean)
}

function check(text: string, min: number, max: number, whole: boolean): string | null {
  const value = parse(text)
  if (!Number.isFinite(value)) return 'Enter a number.'
  if (whole && !Number.isInteger(value)) return 'Enter a whole number.'
  if (value < min || value > max) {
    return `Enter a number from ${min.toLocaleString('en-US')} to ${max.toLocaleString('en-US')}.`
  }
  return null
}

function fillPercent(value: number, { min, max }: { min: number; max: number }) {
  return max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 0
}
