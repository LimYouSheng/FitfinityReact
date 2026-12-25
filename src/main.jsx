import { watchInstallPrompt } from './app/installPrompt.js'
import { startReturnDiagnostics } from './app/returnDiagnostics.js'
import { portalServices } from './services/defaultPortalServices.js'
import AppUpdateGate from './components/AppUpdateGate.jsx'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { ActionConfirmationProvider } from './components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from './components/EditGuardProvider.jsx'
import { NotificationProvider } from './components/NotificationProvider.jsx'
import './styles.css'
import { applyTheme, readTheme } from './app/theme.js'

const stopInstallPrompt = watchInstallPrompt()
if (import.meta.hot) import.meta.hot.dispose(stopInstallPrompt)
applyTheme(readTheme())
const stopDiagnostics = startReturnDiagnostics()
if (import.meta.hot) import.meta.hot.dispose(stopDiagnostics)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <NotificationProvider>
      <ActionConfirmationProvider>
        <EditGuardProvider>
          <AppUpdateGate services={portalServices}><App /></AppUpdateGate>
        </EditGuardProvider>
      </ActionConfirmationProvider>
    </NotificationProvider>
  </StrictMode>,
)
