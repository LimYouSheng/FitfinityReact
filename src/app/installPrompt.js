import { installNames } from './installNames.js'

// Chromium can announce installability before the sign-in form mounts.
// Each native prompt can be used only once, from the user's click.
let deferred
let installed = false

// Desktop-mode Safari identifies an iPad as a touch-capable Mac.
export function isIPad(device = navigator) {
  return /iPad/.test(device.userAgent) || (device.platform === 'MacIntel' && device.maxTouchPoints > 1 && !/iPhone|iPod/.test(device.userAgent))
}

// Each Home Screen copy keeps its own launch name. In a browser a verified
// session takes precedence over the invitation's public, allowlisted hint.
export function setInstallName(verifiedRole) {
  const link = document.querySelector('link[rel="manifest"]')
  if (!link) return
  const hint = Object.keys(installNames).find(role => location.search === '?install=' + role)
  const role = isInstalled() || !Object.hasOwn(installNames, verifiedRole) ? hint : verifiedRole
  const name = role ? installNames[role] : 'OneFitfinity Staff'
  const path = import.meta.env.BASE_URL + 'manifest' + (role ? '-' + role : '') + (isIPad() ? '-ipad' : '') + '.webmanifest'
  if (link.getAttribute('href') === path) return
  deferred = null
  document.title = name
  for (const meta of document.querySelectorAll('meta[name="application-name"],meta[name="apple-mobile-web-app-title"]')) {
    meta.content = name
  }
  link.setAttribute('href', path)
}

export function watchInstallPrompt() {
  setInstallName()
  function capture(event) {
    event.preventDefault()
    deferred = event
    installed = false
  }
  function finish() {
    deferred = null
    installed = true
  }
  window.addEventListener('beforeinstallprompt', capture)
  window.addEventListener('appinstalled', finish)
  return () => {
    window.removeEventListener('beforeinstallprompt', capture)
    window.removeEventListener('appinstalled', finish)
    deferred = null
    installed = false
  }
}

export function isInstalled() {
  return installed || navigator.standalone === true ||
    ['standalone', 'minimal-ui', 'window-controls-overlay'].some(mode => window.matchMedia?.('(display-mode: ' + mode + ')').matches)
}

export function takeInstallPrompt() {
  const prompt = deferred
  deferred = null
  return prompt
}

export function installInstructions({ userAgent, platform, maxTouchPoints }) {
  const ios = /iPhone|iPad|iPod/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)
  if (ios) return 'Open this page in Safari, tap Share → Add to Home Screen, then tap Add.'
  if (/Android/.test(userAgent)) {
    if (/EdgA\//.test(userAgent)) return 'In Edge, open the menu and choose Add to phone, then Install.'
    return 'Open this page in Chrome, tap ⋮ → Add to Home screen, then choose Install.'
  }
  if (/Edg\//.test(userAgent)) return 'In Edge, select the install icon in the address bar or open the Apps menu and choose Install this site as an app.'
  if (/Chrome\//.test(userAgent)) return 'In Chrome, open ⋮ → Cast, save and share → Install page as app.'
  if (/Mac/.test(platform)) return 'On macOS Sonoma or later, open this page in Safari and choose File → Add to Dock, then Add.'
  return 'Open this page in Chrome or Edge and select the install icon in the address bar.'
}
