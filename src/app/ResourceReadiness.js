import { createContext } from 'react'

// Readiness belongs to the current account snapshot, not navigation or focus events.
export default createContext(null)
