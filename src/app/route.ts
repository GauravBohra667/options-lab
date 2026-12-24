import { useEffect, useState } from 'react'

const SCREENS = ['hedge', 'strategy', 'price', 'smile', 'speed'] as const
export type ScreenName = (typeof SCREENS)[number]

export interface Route {
  screen: ScreenName
  /** Whatever follows the ? after the #, such as a shared position. */
  query: string
}

function read(): Route {
  const [name = '', query = ''] = location.hash.slice(1).split(/\?(.*)/s)
  return { screen: SCREENS.find((screen) => screen === name) ?? 'hedge', query }
}

/** The part of the address after #. It works on any static host and offline. */
export function useRoute(): Route {
  const [route, setRoute] = useState(read)
  useEffect(() => {
    const update = () => {
      setRoute(read())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  return route
}
