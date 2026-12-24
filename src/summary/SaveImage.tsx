import { useState } from 'react'
import { type Card, saveCard } from './card'

/** `card` is null while the results on screen are still being worked out. */
export function SaveImage({ card, name }: { card: (() => Card) | null; name: string }) {
  const [state, setState] = useState<'ready' | 'saving' | 'saved' | 'failed'>('ready')

  async function save(make: () => Card) {
    setState('saving')
    try {
      await saveCard(make(), name)
      setState('saved')
      setTimeout(() => setState((now) => (now === 'saved' ? 'ready' : now)), 3_000)
    } catch {
      setState('failed')
    }
  }

  return (
    <>
      <button
        type="button"
        className="quiet-button small"
        disabled={!card || state === 'saving'}
        onClick={() => card && void save(card)}
      >
        {state === 'saved' ? 'Image saved' : 'Save as image'}
      </button>
      <span role="status" className={state === 'failed' ? 'save-failed' : 'visually-hidden'}>
        {state === 'saved' ? 'Image saved' : state === 'failed' ? 'The image could not be made.' : ''}
      </span>
    </>
  )
}
