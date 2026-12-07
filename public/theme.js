// Light, dark, or match the system. Loaded in <head> without defer, so the
// theme is on <html data-theme> before the first paint and the page never
// flashes the wrong colours. Then it wires the ONE rail button (#themeToggle,
// drawn by shell.js): it shows a sun in dark mode and a moon in light mode
// (shell.css picks the icon from data-theme), with a small dot under it while
// the page follows the system. Each click shows the OTHER theme (flip), so a
// click always changes what you see; "Match my computer" is chosen from the
// command palette (Theme.set('system')). The choice is remembered under the
// `theme` key (`light`, `dark`, absent = system); "system" follows the OS live.
// A switch cross-fades the whole page as one picture (a view transition) when
// the browser has it and motion is allowed; otherwise it switches at once.
;(() => {
  const KEY = 'theme'
  const CHOICES = ['light', 'dark', 'system']
  const NAME = { light: 'Light', dark: 'Dark', system: 'Match my computer' }
  const root = document.documentElement
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)') // no cross-fade when motion is reduced

  const read = () => {
    try {
      const v = localStorage.getItem(KEY)
      return v === 'light' || v === 'dark' ? v : 'system'
    } catch {
      return 'system'
    }
  }
  let choice = read()

  /** The theme on screen for a choice: system follows the OS. */
  const shown = c => (c === 'dark' || (c === 'system' && media.matches) ? 'dark' : 'light')

  const apply = () => {
    root.dataset.theme = shown(choice)
    const btn = document.getElementById('themeToggle')
    if (!btn) return
    btn.dataset.choice = choice
    const other = root.dataset.theme === 'dark' ? 'light' : 'dark'
    const label = `Theme: ${NAME[choice]}${choice === 'system' ? ` (${root.dataset.theme})` : ''}. Click for ${other}.`
    btn.title = label
    btn.setAttribute('aria-label', label)
  }

  /** Paint the new theme as one cross-fade of the whole page, or at once when that is not available or not wanted. */
  const paint = () => {
    if (typeof document.startViewTransition !== 'function' || calm.matches) return apply()
    document.startViewTransition(apply)
  }

  /** Remember and show a choice: light, dark or system. */
  const set = c => {
    if (!CHOICES.includes(c) || c === choice) return
    const before = shown(choice)
    choice = c
    try {
      if (c === 'system') localStorage.removeItem(KEY)
      else localStorage.setItem(KEY, c)
    } catch {}
    if (shown(c) === before) apply() // same colours (e.g. light to system on a light computer): only the button changes
    else paint()
  }

  /** The rail button: show the other theme, whatever the choice was. */
  const flip = () => set(root.dataset.theme === 'dark' ? 'light' : 'dark')

  apply()
  media.addEventListener?.('change', () => choice === 'system' && paint())
  document.addEventListener('DOMContentLoaded', () => {
    document.addEventListener('click', e => {
      if (e.target.closest?.('#themeToggle')) flip()
    })
    apply()
  })

  window.Theme = { set, flip, get: () => choice }
})()
