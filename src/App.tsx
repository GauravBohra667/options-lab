import { InstallButton } from './app/InstallButton'
import { ThemeButton } from './app/ThemeButton'
import { UpdateBanner } from './app/UpdateBanner'
import { Pricer } from './pricer/Pricer'

export function App() {
  return (
    <>
      <a className="skip" href="#main">
        Skip to the option pricer
      </a>
      <header className="top">
        <div className="brand">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
            <path d="M4 22h11L27 8" className="logo-line" />
            <circle cx="15" cy="22" r="3" className="logo-dot" />
          </svg>
          Options Lab
        </div>
        <div className="top-actions">
          <InstallButton />
          <ThemeButton />
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <div className="intro">
          <h1>What is an option worth?</h1>
          <p>Move a slider and watch the price respond. Every underlined word has a plain-English explanation.</p>
        </div>
        <Pricer />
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
