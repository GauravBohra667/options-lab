import { useEffect, useState } from 'react'
import { registerSW } from 'virtual:pwa-register'

const HOUR = 60 * 60 * 1000

/**
 * Keeps visitors on the newest version. The offline copy opens first, then the
 * browser checks for an update. If one arrives before the visitor has touched
 * anything the page reloads into it. Otherwise it waits for them to say when.
 */
export function UpdateBanner() {
  const [update, setUpdate] = useState<(() => void) | null>(null)

  useEffect(() => {
    let touched = false
    const onTouch = () => {
      touched = true
    }
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const
    events.forEach((name) => window.addEventListener(name, onTouch, { passive: true }))

    let timer: ReturnType<typeof setInterval> | undefined
    let onVisible: (() => void) | undefined
    const apply = registerSW({
      immediate: true,
      onNeedRefresh() {
        const install = () => void apply(true)
        if (touched) setUpdate(() => install)
        else install()
      },
      onRegisteredSW(_url, registration) {
        if (!registration) return
        // Being offline makes this fail, which is fine: it runs again later.
        const check = () => void registration.update().catch(() => {})
        timer = setInterval(check, HOUR)
        onVisible = () => document.visibilityState === 'visible' && check()
        document.addEventListener('visibilitychange', onVisible)
      },
    })
    return () => {
      events.forEach((name) => window.removeEventListener(name, onTouch))
      clearInterval(timer)
      if (onVisible) document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  return (
    <div className="update" role="status">
      {update && (
        <div className="update-box">
          <span>A new version is ready. Your inputs will be kept.</span>
          <button type="button" className="accent-button" onClick={update}>
            Update now
          </button>
        </div>
      )}
    </div>
  )
}
