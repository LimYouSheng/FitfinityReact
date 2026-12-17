// A native Back can unmount the inbox between separate Window listeners.
// Finish overlay work in the same callback before React replaces the page.
const overlays = new Set()
const routes = new Set()

function traverse() {
  for (const listener of [...overlays, ...routes]) listener()
}

function subscribe(group, listener) {
  if (!overlays.size && !routes.size) window.addEventListener('popstate', traverse)
  group.add(listener)
  return () => {
    group.delete(listener)
    if (!overlays.size && !routes.size) window.removeEventListener('popstate', traverse)
  }
}

export const onOverlayTraversal = listener => subscribe(overlays, listener)
export const onRouteTraversal = listener => subscribe(routes, listener)
