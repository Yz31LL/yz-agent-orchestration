// The Inbox page (#/inbox): the same two tabs as the panel at full width, with every row, the filter chips and the
// folded tickets (spec docs/superpowers/specs/2026-12-25-inbox-design.md). It is one more SURFACE of inbox.js: this
// file only puts the page's section on it, keeps the count in the page title, and reads the link.
//
//   #/inbox               Waiting for you
//   #/inbox?tab=news      the News tab
//   #/inbox?row=<key>     that row brought into view (a pop-up's button, in Part 2)
//
// The shell (shell.js) calls open(query) when the page shows and close() when it is left.
;(() => {
  const api = { open() {}, close() {} }
  window.InboxPage = api
  if (!window.document) return

  const section = () => window.document.getElementById('inboxView')
  let off = null // stops the title following the count; null while the page is not showing
  // One number per open, bumped by every open AND every close: a refresh that settles after the page was left, or
  // after it was opened again with another query, sees a newer number and does nothing (no jump to an old row).
  let generation = 0
  /** The page title carries the one count, like the button: what holds an agent up now. */
  const title = data => window.Shell?.setTitle('Inbox', 'inbox', data ? Number(data.counts?.now) || 0 : undefined)

  api.open = (query = {}) => {
    const I = window.Inbox
    const el = section()
    if (!I || !el) return
    const mine = ++generation
    // The full page and the panel show the same thing: going to #/inbox (a typed address, a reload, a link) closes
    // the panel, WITHOUT sending the focus to the header button (close(false)). isOpen is a getter on window.Inbox.
    if (I.isOpen) I.close(false)
    I.mount(el, { full: true })
    if (!off) off = I.onChange(title)
    title(I.data)
    // Shown at once: it sets the tab, and it brings the row into view when the list is already there.
    I.show({ tab: query.tab, row: query.row }, el)
    const done = I.refresh()
    // ⚠️ On a FRESH load (#/inbox?row=<key> pasted or reloaded) the list is not there yet, so the show above found
    // no row to scroll to: once the refresh has settled, and only if this page is still the one showing with this
    // query, show the row again. A failed refresh still tries, on the last list; its rejection is swallowed here
    // (inbox.js says the failure on the page itself).
    if (query.row) {
      Promise.resolve(done)
        .catch(() => {})
        .then(() => {
          if (mine === generation) I.show({ row: query.row }, el)
        })
    }
  }

  api.close = () => {
    generation++
    const el = section()
    if (el) window.Inbox?.unmount(el)
    off?.()
    off = null
  }
})()
