import { useState } from 'react'

/** Copies a link holding the whole position. Falls back to showing it. */
export function ShareButton({ text }: { text: string }) {
  const [state, setState] = useState<{ text: string; copied: boolean } | null>(null)
  const link = `${location.origin}${location.pathname}#strategy?${text}`
  // A message about an older version of the position no longer applies.
  const current = state?.text === text ? state : null

  async function copy() {
    let copied = true
    try {
      await navigator.clipboard.writeText(link)
    } catch {
      copied = false
    }
    setState({ text, copied })
  }

  return (
    <div className="share">
      <button type="button" className="quiet-button small" onClick={() => void copy()}>
        {current?.copied ? 'Link copied' : 'Copy link'}
      </button>
      <span role="status" className="visually-hidden">
        {current?.copied ? 'Link copied' : ''}
      </span>
      {current && !current.copied && (
        <label className="share-link">
          Copy this link
          <input readOnly value={link} onFocus={(event) => event.target.select()} />
        </label>
      )}
    </div>
  )
}
