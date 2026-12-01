import { render as renderComponent } from '@testing-library/react'
import { NotificationProvider } from '../components/NotificationProvider.jsx'

/** Component failure assertions exercise the same banner owner as the portal. */
export function render(ui, options = {}) {
  const Existing = options.wrapper
  const Wrapper = ({ children }) => <NotificationProvider>{Existing ? <Existing>{children}</Existing> : children}</NotificationProvider>
  return renderComponent(ui, { ...options, wrapper: Wrapper })
}
