// What a browser on the phone can do and the web view of an app cannot: save, share, print, copy, open another app.
// Main.java puts it into the page. `KalyaniApp` is Bridge.java.
(() => {
  if (window.kalyaniBridge) return
  window.kalyaniBridge = true
  const app = window.KalyaniApp
  const base64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = no; r.readAsDataURL(blob) })
  const save = (url, name) => fetch(url).then(r => r.blob()).then(async b => app.save(name || 'file', b.type, await base64(b))).catch(() => app.say('The file could not be saved.'))
  window.kalyaniSave = save

  // Links that save a file
  const own = a => a.hasAttribute('download') && /^(blob|data):/.test(a.href)
  const A = HTMLAnchorElement.prototype, click = A.click, send = A.dispatchEvent
  A.click = function () { own(this) ? save(this.href, this.download) : click.call(this) }
  A.dispatchEvent = function (e) { if (e.type === 'click' && !this.isConnected && own(this)) { save(this.href, this.download); return true } return send.call(this, e) }
  document.addEventListener('click', e => { const a = e.target.closest?.('a[download]'); if (a && own(a)) { e.preventDefault(); save(a.href, a.download) } }, true)

  // Another tab: there is none here. null makes the page take its other way (it saves the file instead).
  window.open = url => { if (url) app.open(new URL(url, location.href).href); return null }

  const define = (name, value) => Object.defineProperty(navigator, name, { value, configurable: true })
  define('canShare', d => !!d && (d.files ? d.files.length === 1 : !!(d.text || d.url)))
  define('share', async d => {
    const text = [d.text, d.url].filter(Boolean).join('\n'), f = d.files?.[0]
    app.share(f ? f.name : '', f ? f.type : '', f ? await base64(f) : '', text)
  })
  define('clipboard', { writeText: async text => app.copy(String(text)), readText: async () => { throw new DOMException('Not here', 'NotAllowedError') } })

  // The page as it is at this moment. Styles that a script made are written out, because the copy runs no script.
  window.print = () => {
    const page = document.documentElement.cloneNode(true)
    page.querySelectorAll('script, link[rel=modulepreload]').forEach(x => x.remove())
    const live = [...document.querySelectorAll('style')]
    page.querySelectorAll('style').forEach((copy, i) => { try { copy.textContent = [...live[i].sheet.cssRules].map(r => r.cssText).join('\n') } catch { /* keeps its text */ } })
    const sideways = live.some(s => /@page[^}]*landscape/.test(s.textContent))
    // Nothing moves on paper: what fades in would still be invisible
    page.querySelector('head').insertAdjacentHTML('beforeend', '<style>*, *::before, *::after { animation: none !important; transition: none !important }</style>')
    app.print('<!doctype html>' + page.outerHTML, document.title, sideways)
  }
})()
