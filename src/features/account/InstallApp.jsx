import { useEffect, useRef, useState } from 'react'
import { installInstructions, isInstalled, takeInstallPrompt } from '../../app/installPrompt.js'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'

export default function InstallApp({ disabled }) {
  const [installed, setInstalled] = useState(isInstalled)
  const [help, setHelp] = useState(false)
  const [busy, setBusy] = useState(false)
  const prompting = useRef(false)
  useEffect(() => {
    const finish = () => setInstalled(true)
    window.addEventListener('appinstalled', finish)
    return () => window.removeEventListener('appinstalled', finish)
  }, [])

  async function install() {
    if (prompting.current) return
    const event = takeInstallPrompt()
    if (!event) return setHelp(true)
    prompting.current = true
    setBusy(true)
    try {
      await event.prompt()
      const choice = await event.userChoice
      if (choice?.outcome === 'accepted') setInstalled(true)
    } catch {
      setHelp(true)
    } finally {
      prompting.current = false
      setBusy(false)
    }
  }

  if (installed) return null
  return <>
    <button data-action-size="auth" type="button" className="text-action auth-install" disabled={disabled || busy} onClick={install}>Install OneFitfinity</button>
    <ConfirmDialog open={help} title="Install OneFitfinity" hideConfirm cancelLabel={null} onCancel={() => setHelp(false)}>
      <p>{installInstructions(navigator)}</p>
    </ConfirmDialog>
  </>
}
