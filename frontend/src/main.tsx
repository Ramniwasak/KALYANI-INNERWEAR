import GlobalStyles from '@mui/material/GlobalStyles'
import { ThemeProvider } from '@mui/material/styles'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import '@fontsource-variable/ibm-plex-sans'
import './app/styles.css'
import { theme } from './app/theme'
import { cssVariables } from './app/tokens'
import { part } from './components/lazy'
import { Gate } from './login/Gate'
import { ON_WEB } from './login/server'

const Inside = part(() => import('./app/Inside'), m => m.Inside, <main className="gate"><section className="gate-box"><p>Opening…</p></section></main>)

createRoot(document.getElementById('root')!).render(
  <StrictMode><ThemeProvider theme={theme}><GlobalStyles styles={cssVariables} /><HashRouter><Gate><Inside /></Gate></HashRouter></ThemeProvider></StrictMode>,
)

// Lets the web page be installed like an app.
if (ON_WEB && 'serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => { /* works as a normal page */ })
