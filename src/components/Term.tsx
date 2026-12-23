import { type ReactNode, useId, useLayoutEffect, useRef, useState } from 'react'
import { GLOSSARY, type TermKey } from '../lib/glossary'

/** A word with its definition on hover, focus or tap. Escape closes it. */
export function Term({ name, children }: { name: TermKey; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const tip = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    if (!open) return
    function place() {
      if (!button.current || !tip.current) return
      const word = button.current.getBoundingClientRect()
      const box = tip.current.getBoundingClientRect()
      const margin = 8
      const centred = word.left + word.width / 2 - box.width / 2
      const left = Math.max(margin, Math.min(centred, document.documentElement.clientWidth - box.width - margin))
      const above = word.top - box.height - margin
      tip.current.style.left = `${left}px`
      tip.current.style.top = `${above > margin ? above : word.bottom + margin}px`
    }
    const close = () => setOpen(false)
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close()
    const onPointer = (event: PointerEvent) => !button.current?.contains(event.target as Node) && close()
    place()
    // Tabbing to a word can scroll the page, so follow the word, do not close.
    window.addEventListener('scroll', place, { capture: true, passive: true })
    window.addEventListener('resize', place)
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPointer)
    return () => {
      window.removeEventListener('scroll', place, { capture: true })
      window.removeEventListener('resize', place)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointer)
    }
  }, [open])

  return (
    <>
      <button
        ref={button}
        type="button"
        className="term"
        aria-describedby={open ? id : undefined}
        onClick={() => setOpen(true)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onPointerEnter={(event) => event.pointerType === 'mouse' && setOpen(true)}
        onPointerLeave={(event) =>
          event.pointerType === 'mouse' && document.activeElement !== event.currentTarget && setOpen(false)
        }
      >
        {children}
      </button>
      {open && (
        <span ref={tip} id={id} role="tooltip" className="tooltip">
          {GLOSSARY[name]}
        </span>
      )}
    </>
  )
}
