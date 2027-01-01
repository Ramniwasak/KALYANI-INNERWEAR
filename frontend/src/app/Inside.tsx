import { Database } from '../modules/masters/Database'
import { useEffect } from 'react'
import { App } from './App'
import { prepare } from './pages'

/** Everything behind the login of the office. The login page and the vendors do not need it, so their browsers do not get it. */
export const Inside = () => {
  useEffect(prepare, [])
  return <Database><App /></Database>
}
