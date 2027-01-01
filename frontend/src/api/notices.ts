import { say } from './store'

/** What somebody else did, one after the other at the bottom of the screen. It waits until the person looks at this browser tab. */
const LONG = 4500
let waiting: string[] = [], showing = false
const next = () => {
  if (showing || !waiting.length || document.hidden) return
  showing = true
  say(waiting.shift()!)
  setTimeout(() => { showing = false; next() }, LONG)
}
document.addEventListener('visibilitychange', next)
/** More than one at once is what came while the person was away. It becomes one line, with the newest first. */
export const notice = (texts: string[]) => {
  const newest = texts.slice(-3).reverse()
  waiting.push(texts.length > 1 ? `While you were away: ${newest.join(' · ')}${texts.length > 3 ? ` · and ${texts.length - 3} more` : ''}` : texts[0])
  waiting = waiting.slice(-5)
  next()
}
export const forgetNotices = () => { waiting = [] }
