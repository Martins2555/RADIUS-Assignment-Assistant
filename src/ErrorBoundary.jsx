import React from 'react'
import { reportError } from './sentry.js'

// Catches render-time crashes anywhere below it (including lazy-loaded screens)
// so a student never gets stuck on a blank white screen. Saved chats stay safe in
// their account — Reload simply reloads the page.
export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, message: '' }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error && error.message ? String(error.message) : '' }
  }

  componentDidCatch(error, info) {
    console.error('RADIUS hit an unexpected error:', error, info?.componentStack)
    reportError(error, { componentStack: info?.componentStack })
    if (typeof this.props.onError === 'function') {
      try { this.props.onError(error, info) } catch (e) { /* reporting must never crash the fallback */ }
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children
    if (this.props.fallback) return this.props.fallback

    const box = {
      minHeight: '100vh',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '0.9rem',
      padding: '2rem',
      boxSizing: 'border-box',
      textAlign: 'center',
      backgroundColor: '#06070a',
      color: '#f3f4f6',
      fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
    }
    return (
      <div role="alert" style={box}>
        <img src="/logo.webp" alt="RADIUS" width="64" height="64" style={{ borderRadius: '14px' }} />
        <h1 style={{ fontSize: '1.35rem', margin: '0.2rem 0 0' }}>Something went wrong</h1>
        <p style={{ margin: 0, maxWidth: '360px', fontSize: '0.92rem', lineHeight: 1.55, color: '#a1a1aa' }}>
          RADIUS hit an unexpected problem. Your saved chats are safe in your account.
        </p>
        <button
          type="button"
          onClick={() => (this.props.onReload ? this.props.onReload() : window.location.reload())}
          style={{
            marginTop: '0.4rem',
            padding: '0.75rem 2rem',
            borderRadius: '12px',
            border: 'none',
            backgroundColor: '#34d27b',
            color: '#052412',
            fontWeight: 700,
            fontSize: '0.95rem',
            cursor: 'pointer',
          }}
        >
          Reload
        </button>
      </div>
    )
  }
}

export default ErrorBoundary
