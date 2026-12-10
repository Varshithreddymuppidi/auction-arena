import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles.css'
import './flags.css'
import { applyTheme } from './hooks/useTheme.ts'

try {
  const saved = window.localStorage.getItem('auction_arena_theme')
  const preferred =
    saved === 'dark' || saved === 'light'
      ? saved
      : window.matchMedia?.('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
  applyTheme(preferred)
} catch {
  applyTheme('light')
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><App /></React.StrictMode>,
)

