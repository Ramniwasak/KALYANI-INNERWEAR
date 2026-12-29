import { ThemeProvider } from '@mui/material/styles'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import '@fontsource-variable/ibm-plex-sans'
import { App } from './app/App'
import './app/styles.css'
import { theme } from './app/theme'
import { Gate } from './login/Gate'
import { ON_WEB } from './login/server'
import { Database } from './modules/masters/Database'

createRoot(document.getElementById('root')!).render(
  <StrictMode><ThemeProvider theme={theme}><HashRouter><Gate><Database><App /></Database></Gate></HashRouter></ThemeProvider></StrictMode>,
)

// Lets the web page be installed like an app.
if (ON_WEB && 'serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => { /* works as a normal page */ })
