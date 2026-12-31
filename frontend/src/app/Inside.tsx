import { Database } from '../modules/masters/Database'
import { App } from './App'

/** Everything behind the login of the office. The login page and the vendors do not need it, so their browsers do not get it. */
export const Inside = () => <Database><App /></Database>
