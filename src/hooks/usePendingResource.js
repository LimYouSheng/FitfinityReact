import { useContext } from 'react'
import ResourceReadiness from '../app/ResourceReadiness.js'

export default function usePendingResource(name) {
  const resources = useContext(ResourceReadiness)
  return resources?.[name]?.ready === false
}
