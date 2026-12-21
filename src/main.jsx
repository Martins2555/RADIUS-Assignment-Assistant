import React from 'react'
import ReactDOM from 'react-dom/client'
import { SpeedInsights } from '@vercel/speed-insights/react'
import { Analytics } from '@vercel/analytics/react'
import App from './App.jsx'
import { ErrorBoundary } from './ErrorBoundary.jsx'
import { initSentry } from './sentry.js'
import './index.css'

// Initialises lazily (dynamic import of @sentry/react) only if VITE_SENTRY_DSN is set.
initSentry()

// Speed Insights is enabled on the Vercel project; webAnalytics is switched off there
// for now, so <Analytics /> sends nothing until Web Analytics is enabled in Vercel.
function VercelMetrics() {
  return (
    <>
      <SpeedInsights />
      <Analytics />
    </>
  )
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
      <VercelMetrics />
    </ErrorBoundary>
  </React.StrictMode>,
)
