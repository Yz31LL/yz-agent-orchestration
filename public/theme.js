// Light, dark, or match the system. Loaded in <head> without defer, so the
// theme is on <html data-theme> before the first paint and the page never
// flashes the wrong colours. The choice is remembered under the `theme` key
// (`light`, `dark`, absent = system); "system" follows the OS live.
//
// The choice is made on the Settings page: three buttons, Light, Dark and
// System, each marked data-theme-choice (settings-page.js draws them). A click
// on one sets it, and the button of the current choice is aria-pressed. The
// Ctrl K palette sets it too (Theme.set). ⚠️ The rail's one theme button is
// gone (2026-12-24: the rail keeps only what is used every day).
;(() => {
  const KEY = 'theme'
  const ORDER = ['light', 'dark', 'system']
  const root = document.documentElement
  const media = window.matchMedia('(prefers-color-scheme: dark)')

  const read = () => {
    try {
      const v = localStorage.getItem(KEY)
      return v === 'light' || v === 'dark' ? v : 'system'
    } catch {
      return 'system'
    }
  }
  let choice = read()

  /** Mark the button of the current choice, where the Settings page has drawn them. */
  const paint = () => {
    for (const b of document.querySelectorAll('[data-theme-choice]')) b.setAttribute('aria-pressed', String(b.dataset.themeChoice === choice))
  }

  const apply = () => {
    root.dataset.theme = choice === 'dark' || (choice === 'system' && media.matches) ? 'dark' : 'light'
    paint()
  }

  const set = c => {
    if (!ORDER.includes(c) || c === choice) return
    choice = c
    try {
      if (c === 'system') localStorage.removeItem(KEY)
      else localStorage.setItem(KEY, c)
    } catch {}
    // Colours cross-fade for a moment instead of snapping (off under reduced motion, see styles.css).
    root.classList.add('theme-fade')
    apply()
    setTimeout(() => root.classList.remove('theme-fade'), 320)
  }

  apply()
  media.addEventListener?.('change', () => choice === 'system' && apply())
  document.addEventListener('DOMContentLoaded', () => {
    document.addEventListener('click', e => {
      const b = e.target?.closest?.('[data-theme-choice]')
      if (b) set(b.dataset.themeChoice) // an unknown choice is refused by set
    })
    apply()
  })

  window.Theme = { set, get: () => choice }
})()
