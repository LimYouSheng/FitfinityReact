import { useContext } from 'react'
import BusyLabel, { ConfirmingWrite } from './BusyLabel.jsx'

export default function SavingLabel({ children = 'Save' }) {
  if (useContext(ConfirmingWrite)) return children
  return <BusyLabel>Saving</BusyLabel>
}
