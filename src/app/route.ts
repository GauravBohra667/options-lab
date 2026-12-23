import { useEffect, useState } from 'react'

export interface Route {
  screen: 'strategy' | 'price'
  /** Whatever follows the ? after the #, such as a shared position. */
  query: string
}

function read(): Route {
  const [name = '', query = ''] = location.hash.slice(1).split(/\?(.*)/s)
  return { screen: name === 'price' ? 'price' : 'strategy', query }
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
