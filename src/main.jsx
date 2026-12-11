import { startReturnDiagnostics } from './app/returnDiagnostics.js'
import AppUpdatePrompt from './components/AppUpdatePrompt.jsx'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { ActionConfirmationProvider } from './components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from './components/EditGuardProvider.jsx'
import { NotificationProvider } from './components/NotificationProvider.jsx'
import './styles.css'
import { applyTheme, readTheme } from './app/theme.js'

applyTheme(readTheme())
const stopDiagnostics = startReturnDiagnostics()
if (import.meta.hot) import.meta.hot.dispose(stopDiagnostics)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <NotificationProvider>
      <ActionConfirmationProvider>
        <EditGuardProvider>
          <App />
          <AppUpdatePrompt />
        </EditGuardProvider>
      </ActionConfirmationProvider>
    </NotificationProvider>
  </StrictMode>,
)
