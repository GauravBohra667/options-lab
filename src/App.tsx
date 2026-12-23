import { useEffect, useRef } from 'react'
import { InstallButton } from './app/InstallButton'
import { type ScreenName, useRoute } from './app/route'
import { ThemeButton } from './app/ThemeButton'
import { UpdateBanner } from './app/UpdateBanner'
import { Simulator } from './hedge/Simulator'
import { Pricer } from './pricer/Pricer'
import { Smile } from './smile/Smile'
import { Strategy } from './strategy/Strategy'

const SCREENS: Record<ScreenName, { link: string; title: string; heading: string; intro: string }> = {
  hedge: {
    link: 'Hedging',
    title: 'Options Lab: simulate hedging an option',
    heading: 'Can you profit without guessing the direction?',
    intro:
      'You trade an option and use shares to cancel out its direction. What is left depends on how much the share moves, not which way.',
  },
  strategy: {
    link: 'Strategies',
    title: 'Options Lab: build option strategies and see the risk',
    heading: 'What could this trade make or lose?',
    intro: 'Pick a strategy, then move the sliders. Every underlined word has a plain-English explanation.',
  },
  price: {
    link: 'Single option',
    title: 'Options Lab: price an option',
    heading: 'What is an option worth?',
    intro: 'Move a slider and watch the price respond. Every underlined word has a plain-English explanation.',
  },
  smile: {
    link: 'Smile',
    title: 'Options Lab: plot a volatility smile',
    heading: 'What does the market expect?',
    intro: 'Open a list of option prices to see the volatility behind each one, and which prices cannot be right.',
  },
}

export function App() {
  const route = useRoute()
  const main = useRef<HTMLElement>(null)
  const screen = SCREENS[route.screen]

  useEffect(() => {
    document.title = screen.title
  }, [screen.title])

  return (
    <>
      <button type="button" className="skip" onClick={() => main.current?.focus()}>
        Skip to the main content
      </button>
      <header className="top">
        <div className="brand">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
            <path d="M4 22h11L27 8" className="logo-line" />
            <circle cx="15" cy="22" r="3" className="logo-dot" />
          </svg>
          Options Lab
        </div>
        <nav aria-label="Screens">
          {(['hedge', 'strategy', 'price', 'smile'] as const).map((name) => (
            <a key={name} href={`#${name}`} aria-current={route.screen === name ? 'page' : undefined}>
              {SCREENS[name].link}
            </a>
          ))}
        </nav>
        <div className="top-actions">
          <InstallButton />
          <ThemeButton />
        </div>
      </header>
      <main ref={main} tabIndex={-1}>
        <div className="intro">
          <h1>{screen.heading}</h1>
          <p>{screen.intro}</p>
        </div>
        {/* The key starts afresh when a different shared position is opened. */}
        {route.screen === 'hedge' && <Simulator />}
        {route.screen === 'strategy' && <Strategy key={route.query} query={route.query} />}
        {route.screen === 'price' && <Pricer />}
        {route.screen === 'smile' && <Smile />}
      </main>
      <footer>
        <p>
          <strong>For education, not financial advice.</strong> Results come from simplified models with made-up example
          inputs, not live market data. Everything is worked out in your browser and nothing you enter is sent anywhere.
        </p>
      </footer>
      <UpdateBanner />
    </>
  )
}
