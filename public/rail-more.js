// More: every page that is not on the rail itself.
// The rail had grown to 18 page links. Grouped, they still did not fit: on a 768 px high window the list scrolled,
// and with the rail closed seven icons were cut off (the user, 2026-12-24: "UI on sidebar is too many"). So the rail
// shows six pages (RailGroups.rail) and this More button, and More opens a panel BESIDE the rail with every other
// page in its group (RailGroups.more). Under 720 px the rail is a 56 px bar along the bottom (shell.css) with fewer
// pages still (RailGroups.bar); there More is a sheet that rises above the bar, and it also holds what the bar has
// no room for: Alerts, Spend today, Phone on and Settings.
//
// Rules this file keeps:
// - More is a modal dialog at every width: the button says aria-expanded, the focus moves to the first link, Tab and
//   Shift+Tab stay inside, Escape (taken with preventDefault, so the Ask drawer does not close too), Close or a
//   click outside closes it and gives the focus back to More. Following a link closes it.
// - Opening it folds a hover-opened rail (Shell.collapseRail, as the Alerts panel does), so the panel stands beside
//   the 56 px rail and never under its labels. A pinned rail stays open and the panel stands beside that.
// - The Spend today and Phone on slots (spend.js, phone-notice.js find them by id) MOVE into the sheet while the
//   window is narrow and back to their places in the rail when it is wide, so each keeps its one button and its
//   popover. ⚠️ The sheet is drawn again when the width crosses 720 px (its pages differ): the slots go home FIRST,
//   or the redraw would throw them away with the old sheet.
// - Alerts in the sheet is a proxy: its row clicks the real bell (notify.js), and the bell's count is copied onto
//   the row and onto More, so a waiting ask is not lost from view. Wide, the bell is on the rail and More shows none.
// - More is marked (as a page link is) while the page shown is one of its pages.
// - ⚠️ A count never waits out of sight. A page that shows a count on its link (Master's open suggestions) hands it
//   to More with RailMore.count(view, n, title): More draws it on that page's row and, summed, on itself.
// - The theme is not here: it is chosen on the Settings page (settings-page.js) or in the Ctrl K palette.
//
//   PURE: sheetHtml(groups, current, { foot }), nextFocus(count, at, back), moreLit(view, narrow),
//         waitingSum(counts, views), badgeText(n)
//   LIVE: mounts itself after shell.js; RailMore.light(view) re-marks it (the shell's route listener calls it);
//         RailMore.count(view, n, title) shows what waits on one of its pages
;(() => {
  const R = window.RailGroups
  const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`
  const ICON = {
    close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
    bell: svg('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>'),
  }

  /** What the phone-width bar has no room for: Alerts, the Spend and Phone on slots, Settings. */
  const footHtml = current =>
    `<div class="rail-group rm-foot" role="group" aria-labelledby="rm-foot"><div class="rail-group-head"><h2 class="rail-group-label" id="rm-foot">Also here</h2></div>` +
    `<button type="button" class="rail-item" data-rm-alerts><span class="rail-icon">${ICON.bell}<span class="rm-count" hidden></span></span><span class="rail-label">Alerts</span></button>` +
    `<div class="rm-slots" id="railMoreSlots"></div>` +
    `${R.linkHtml(R.linkFor('settings'), current)}</div>`

  /** The sheet: its heading and Close, the pages in their groups, and (`foot`, the phone-width bar) what lived in the bar's foot. */
  const sheetHtml = (groups, current, { foot = true } = {}) =>
    `<div class="rm-backdrop" data-rm-close></div>` +
    `<div class="rm-sheet" role="dialog" aria-modal="true" aria-labelledby="railMoreTitle">` +
    `<div class="rm-head"><h2 class="rm-title" id="railMoreTitle">More</h2><button type="button" class="rm-x" data-rm-close aria-label="Close">${ICON.close}</button></div>` +
    `<nav class="rm-nav" aria-label="More pages">${R.navHtml(groups, current, 'rm-')}</nav>` +
    `${foot ? footHtml(current) : ''}</div>`

  /** Where Tab (or Shift+Tab with `back`) goes from focusable `at` of `count`: wrap at the ends, null inside. */
  function nextFocus(count, at, back) {
    if (!count) return null
    if (at < 0) return back ? count - 1 : 0
    if (back && at === 0) return count - 1
    if (!back && at === count - 1) return 0
    return null
  }

  /**
   * More stands for the page shown when that page is one of its own. Beside the wide rail those are the pages in
   * its groups (Settings has its own link on the rail there). In the phone-width bar (`narrow`) they are every page
   * that is not in the bar, Settings included.
   */
  function moreLit(view, narrow = false) {
    if (typeof view !== 'string' || !view) return false
    if (narrow) return !R.bar().includes(view)
    return R.more().some(g => g.entries.some(e => e.view === view))
  }

  /** A count as a whole number: anything else, or less than one, is nothing. */
  const whole = n => (Number.isFinite(Number(n)) && Number(n) >= 1 ? Math.floor(Number(n)) : 0)
  /** What waits on the pages in `views` (the pages More holds now), from `counts` (view -> how many). */
  function waitingSum(counts, views) {
    if (!counts || typeof counts !== 'object' || !Array.isArray(views)) return 0
    return views.reduce((sum, v) => sum + whole(counts[v]), 0)
  }
  /** A badge: the count up to 9, then 9+; nothing for none. */
  const badgeText = n => (whole(n) > 9 ? '9+' : whole(n) ? String(whole(n)) : '')

  const api = { sheetHtml, nextFocus, moreLit, waitingSum, badgeText, light: () => {}, count: () => {} }
  window.RailMore = api

  // ═══ the live half ═══
  const doc = window.document
  if (!doc) return
  const rail = doc.getElementById('rail')
  const btn = doc.getElementById('railMore')
  if (!rail || !btn) return
  const narrow = window.matchMedia('(max-width: 720px)')
  let lit = null

  for (const a of rail.querySelectorAll('.rail-nav a.rail-item[data-view]')) a.classList.toggle('in-bar', R.bar().includes(a.dataset.view))

  const box = doc.createElement('div')
  box.id = 'railMoreSheet'
  box.className = 'rm'
  box.hidden = true
  doc.body.appendChild(box)

  // ─── the slots that move: each remembers what it stood before in the rail ───
  const slots = ['railSpend', 'railPhone'].map(id => doc.getElementById(id)).filter(Boolean).map(el => ({ el, before: el.nextElementSibling }))

  /** Draw the sheet for this width: wide, the pages the rail leaves out; narrow, the pages the bar leaves out and its foot. */
  function draw() {
    for (const s of [...slots].reverse()) s.before?.parentNode?.insertBefore(s.el, s.before)
    box.innerHTML = sheetHtml(narrow.matches ? R.more(R.bar()) : R.more(), lit, { foot: narrow.matches })
    const shelf = box.querySelector('#railMoreSlots')
    if (shelf) for (const s of slots) shelf.appendChild(s.el)
    light(lit)
    paintCount()
  }
  /** The width crossed 720 px: shut the sheet, then draw the one for the new width. */
  function place() {
    close(false)
    draw()
  }

  const focusables = () => [...box.querySelectorAll('.rm-sheet a[href], .rm-sheet button:not([disabled])')].filter(el => !el.closest('[hidden]'))

  function open() {
    window.Shell?.collapseRail?.()
    box.hidden = false
    btn.setAttribute('aria-expanded', 'true')
    light(lit)
    paintCount()
    focusables()[0]?.focus()
  }
  function close(back = true) {
    if (box.hidden) return
    box.hidden = true
    btn.setAttribute('aria-expanded', 'false')
    if (back) btn.focus()
  }

  /** Mark the shown page in the sheet, and More itself when the page is one of its own. */
  function light(view) {
    lit = view
    btn.classList.toggle('is-lit', moreLit(view, narrow.matches))
    for (const a of box.querySelectorAll('a.rail-item[data-view]')) {
      if (a.dataset.view === view) a.setAttribute('aria-current', 'page')
      else a.removeAttribute('aria-current')
    }
  }
  api.light = light

  // ─── the counts: what waits behind More is shown ON More ───
  const counts = {} // view -> how many wait on that page (RailMore.count)
  const titles = {} // view -> the hover text of its row while something waits
  /** Put `text` in the badge of class `cls` on this icon box (made on first use); no text hides it. */
  function badge(el, cls, text) {
    if (!el) return
    let b = el.querySelector(`.${cls}`)
    if (!b) {
      b = doc.createElement('span')
      b.className = cls
      el.appendChild(b)
    }
    b.hidden = !text
    b.textContent = text
  }
  /**
   * The bell's count, copied onto the sheet's Alerts row and onto More (the phone-width bar only: wide, the bell
   * is on the rail). And what waits on a page in More: on that page's row and, summed, on More. More has one
   * corner for a badge, so the alerts take it while there are any.
   */
  function paintCount() {
    const bell = doc.querySelector('#railAlerts .nt-count')
    const alerts = narrow.matches && bell && !bell.hidden ? bell.textContent : ''
    const row = box.querySelector('[data-rm-alerts]')
    badge(row?.querySelector('.rail-icon'), 'rm-count', alerts)
    row?.setAttribute('aria-label', alerts ? `Alerts: ${alerts} waiting` : 'Alerts')
    const links = [...box.querySelectorAll('a.rail-item[data-view]')]
    for (const a of links) {
      badge(a.querySelector('.rail-icon'), 'rm-wait', badgeText(counts[a.dataset.view]))
      if (titles[a.dataset.view]) a.title = titles[a.dataset.view]
    }
    const waiting = waitingSum(counts, links.map(a => a.dataset.view))
    const icon = btn.querySelector('.rail-icon')
    badge(icon, 'rm-count', alerts)
    badge(icon, 'rm-wait', alerts ? '' : badgeText(waiting))
    const said = [alerts ? `${alerts} alerts waiting` : '', waiting ? `${waiting} waiting on its pages` : ''].filter(Boolean).join(', ')
    btn.setAttribute('aria-label', said ? `More pages: ${said}` : 'More pages')
  }
  /** A page in More has `n` things waiting (`title`: its row's hover text). Drawn on its row and, summed, on More. */
  function count(view, n, title) {
    if (typeof view !== 'string' || !view) return
    counts[view] = whole(n)
    if (typeof title === 'string' && title) titles[view] = title
    paintCount()
  }
  api.count = count
  const alertsSlot = doc.getElementById('railAlerts')
  if (alertsSlot && window.MutationObserver) new window.MutationObserver(paintCount).observe(alertsSlot, { subtree: true, childList: true, attributes: true, characterData: true })

  btn.addEventListener('click', () => (box.hidden ? open() : close()))
  // anything else on the rail (a page link, Ask, the bell) shuts More: one thing open beside the rail at a time
  rail.addEventListener('click', e => {
    if (!e.target.closest?.('#railMore')) close(false)
  })
  box.addEventListener('click', e => {
    if (e.target.closest('[data-rm-close]')) return close()
    if (e.target.closest('a.rail-item')) return close(false) // the link goes on to its page
    if (e.target.closest('[data-rm-alerts]')) {
      close(false)
      // after this click has finished, so the alerts panel's own outside-click rule does not shut it at once
      return window.setTimeout(() => doc.querySelector('#railAlerts .nt-bell')?.click(), 0)
    }
  })
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      return close()
    }
    if (e.key !== 'Tab') return
    const list = focusables()
    const to = nextFocus(list.length, list.indexOf(doc.activeElement), e.shiftKey)
    if (to === null) return
    e.preventDefault()
    list[to].focus()
  })

  narrow.addEventListener?.('change', place)
  draw()
  window.Shell?.onRoute?.(r => light(window.Shell.railFor(r)))
})()
