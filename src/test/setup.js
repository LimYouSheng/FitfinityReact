import '@testing-library/jest-dom/vitest'
import { beforeEach, vi } from 'vitest'

// jsdom has no media-query engine; layout-specific suites override this boundary.
beforeEach(() => {
  // jsdom has no layout observer; browser tests verify measured banner clearance.
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
})
