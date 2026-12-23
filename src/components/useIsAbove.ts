import { useEffect, useState } from 'react'

/** True once the element has scrolled off the top of the screen. */
export function useIsAbove(target: React.RefObject<HTMLElement | null>) {
  const [above, setAbove] = useState(false)
  useEffect(() => {
    if (!target.current) return
    const observer = new IntersectionObserver(
      ([entry]) => entry && setAbove(!entry.isIntersecting && entry.boundingClientRect.bottom <= 0),
    )
    observer.observe(target.current)
    return () => observer.disconnect()
  }, [target])
  return above
}
