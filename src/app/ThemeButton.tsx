import { useState } from 'react'

type Theme = 'dark' | 'light'

/** `public/theme.js` applies the saved choice before the first paint. */
export function ThemeButton() {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'))
  const other = theme === 'dark' ? 'light' : 'dark'
  return (
    <button
      type="button"
      className="quiet-button"
      onClick={() => {
        document.documentElement.dataset.theme = other
        setTheme(other)
        try {
          localStorage.setItem('options-lab:theme', other)
        } catch {
          // Without storage the choice lasts until the page closes.
        }
      }}
    >
      {other === 'light' ? 'Light mode' : 'Dark mode'}
    </button>
  )
}
