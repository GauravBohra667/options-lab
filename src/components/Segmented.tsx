import type { ReactNode } from 'react'

interface Props<T extends string> {
  legend: string
  name: string
  value: T
  options: { value: T; label: ReactNode }[]
  onChange(value: T): void
}

/** Radio buttons drawn as one joined control, so arrow keys work for free. */
export function Segmented<T extends string>({ legend, name, value, options, onChange }: Props<T>) {
  return (
    <fieldset className="segmented">
      <legend className="visually-hidden">{legend}</legend>
      {options.map((option) => (
        <label key={option.value}>
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </fieldset>
  )
}
