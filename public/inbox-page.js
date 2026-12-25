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
  /** The page title carries the one count, like the button: what holds an agent up now. */
  const title = data => window.Shell?.setTitle('Inbox', 'inbox', data ? Number(data.counts?.now) || 0 : undefined)

  api.open = (query = {}) => {
    const I = window.Inbox
    const el = section()
    if (!I || !el) return
    I.mount(el, { full: true })
    if (!off) off = I.onChange(title)
    title(I.data)
    I.show({ tab: query.tab, row: query.row }, el)
    I.refresh()
  }

  api.close = () => {
    const el = section()
    if (el) window.Inbox?.unmount(el)
    off?.()
    off = null
  }
})()
