import { useEffect, useRef } from 'react'
import { InstallButton } from './app/InstallButton'
import { type ScreenName, useRoute } from './app/route'
import { ThemeButton } from './app/ThemeButton'
import { UpdateBanner } from './app/UpdateBanner'
import { Simulator } from './hedge/Simulator'
import { Pricer } from './pricer/Pricer'
import { Smile } from './smile/Smile'
import { Speed } from './speed/Speed'
import { Strategy } from './strategy/Strategy'

const SCREENS: Record<ScreenName, { link: string; title: string; heading: string; intro: string }> = {
  hedge: {
    link: 'Hedging',
    title: 'Options Lab: simulate hedging an option',
    heading: 'Hedging simulator',
    intro:
      'Trade an option and use shares to cancel out its direction. What is left depends on how much the share moves, not which way.',
  },
  strategy: {
    link: 'Strategies',
    title: 'Options Lab: build option strategies and see the risk',
    heading: 'Strategy builder',
    intro: 'See what a position could make or lose. Underlined words have a plain-English explanation.',
  },
  price: {
    link: 'Single option',
    title: 'Options Lab: price an option',
    heading: 'Option pricing',
    intro: 'See what one option is worth, and why. Underlined words have a plain-English explanation.',
  },
  smile: {
    link: 'Smile',
    title: 'Options Lab: plot a volatility smile',
    heading: 'Volatility smile',
    intro: 'See the volatility behind each price in an option chain, and which prices cannot be right.',
  },
  speed: {
    link: 'Speed test',
    title: 'Options Lab: Rust against TypeScript, timed',
    heading: 'Speed test',
    intro: 'This app’s sums are done in Rust. Here the same work is timed against TypeScript, on your device, as you watch.',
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
          <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true">
            <rect width="32" height="32" rx="4" className="logo-back" />
            <path d="M5 22h11L27 9" className="logo-line" />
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
        {route.screen === 'speed' && <Speed />}
      </main>
      <footer>
        <p>
          <strong>For education, not financial advice.</strong> Results come from simplified models with made-up example
          inputs, not live market data. Everything is worked out in your browser and nothing you enter is sent anywhere.
        </p>
        <p>
          <a href="#speed" aria-current={route.screen === 'speed' ? 'page' : undefined}>
            {SCREENS.speed.link}
          </a>
        </p>
      </footer>
      <UpdateBanner />
    </>
  )
}
