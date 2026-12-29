import { ThemeProvider } from '@mui/material/styles'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import '@fontsource-variable/ibm-plex-sans'
import { App } from './app/App'
import './app/styles.css'
import { theme } from './app/theme'

createRoot(document.getElementById('root')!).render(
  <StrictMode><ThemeProvider theme={theme}><HashRouter><App /></HashRouter></ThemeProvider></StrictMode>,
)

// Lets the software be installed like an app, and open without internet.
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => { /* works as a normal page */ })
