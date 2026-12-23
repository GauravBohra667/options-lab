import { useCallback, useEffect, useState } from 'react'

const SECONDS = 9

export const prefersStillness = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * A position from 0 to 1 that moves by itself while playing. People who ask
 * their device for less motion start at the end, with nothing moving.
 */
export function usePlayback(ready: boolean) {
  const [at, setAt] = useState(() => (prefersStillness() ? 1 : 0))
  const [playing, setPlaying] = useState(() => !prefersStillness())

  useEffect(() => {
    if (!playing || !ready) return
    let last: number | null = null
    let frame = requestAnimationFrame(function tick(now) {
      // A hidden tab stops the frames. Carry on from where it was.
      const passed = last === null ? 0 : Math.min(100, now - last)
      last = now
      setAt((old) => Math.min(1, old + passed / 1000 / SECONDS))
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [playing, ready])

  const finished = at >= 1
  if (finished && playing) setPlaying(false)

  const seek = useCallback((to: number) => {
    setPlaying(false)
    setAt(Math.min(1, Math.max(0, to)))
  }, [])
  const toggle = useCallback(() => {
    if (finished) setAt(0)
    setPlaying((old) => !old)
  }, [finished])
  /** Plays from the start, or jumps to the end if motion is unwelcome. */
  const restart = useCallback(() => {
    const still = prefersStillness()
    setAt(still ? 1 : 0)
    setPlaying(!still)
  }, [])

  return { at, playing, finished, seek, toggle, restart }
}
