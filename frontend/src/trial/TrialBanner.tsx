import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { NavIcon } from '../components/NavIcon'
import './trial.css'

const HIDDEN_KEY = 'knet-top-bar-hidden'

/** A thin band at the very top of every page saying the app is in its trial version.
 *  Site Managers can fold it away (for screen recordings). That's remembered in
 *  their browser only, whoever is logged in there; everyone else still sees it. */
export function TrialBanner() {
  const { pathname } = useLocation()
  const { user } = useAuth()
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDDEN_KEY) === '1'
    } catch {
      return false // Storage can be blocked.
    }
  })

  // Investors aren't part of the trial.
  if (pathname.startsWith('/investors/') || pathname.startsWith('/for-investors')) return null

  const toggle = user?.role === 'site_manager' && (
    <button
      type="button"
      className={`trial-toggle${hidden ? ' trial-toggle--show' : ''}`}
      aria-expanded={!hidden}
      aria-label={hidden ? 'Show the top bar' : 'Hide the top bar'}
      title={hidden ? 'Show the top bar' : 'Hide the top bar'}
      onClick={() => {
        setHidden(!hidden)
        try {
          localStorage.setItem(HIDDEN_KEY, hidden ? '0' : '1')
        } catch {
          // It stays hidden until the page reloads.
        }
      }}
    >
      <svg viewBox="0 0 12 8" width={12} height={8} aria-hidden="true">
        <path d={hidden ? 'M1 1.5l5 5 5-5' : 'M1 6.5l5-5 5 5'} fill="none" stroke="currentColor" strokeWidth={2} />
      </svg>
    </button>
  )
  if (hidden) return toggle || null

  return (
    <aside className="trial-banner" aria-label="Trial version">
      <p className="trial-banner__text">This app is in its trial version.</p>
      <Link to="/trial" className="trial-banner__link">
        <NavIcon name="help" size={14} />
        About the trial
      </Link>
      <Link to="/for-investors" className="trial-banner__link">
        <NavIcon name="trend" size={14} />
        Investors click here
      </Link>
      {toggle}
    </aside>
  )
}
