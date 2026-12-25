// The Inbox, live: the header button with its one count, the panel that slides in over any page, and the wiring of
// every quick action (spec docs/superpowers/specs/2026-12-25-inbox-design.md). inbox-view.js draws; this file asks
// GET /api/inbox every 15 seconds and after every action, and listens.
//
//   PURE (before the document check, so test/inbox-ui.test.mjs runs them in a vm):
//   actionCall(row, what, value)             { url, body }: the route that action ALREADY has, or null
//   runAction(row, what, value, fetchFn)     POSTs it; { ok } or { ok: false, error: the dashboard's own sentence }
//   repaint(el, html, doc, { openConfirm })  writes markup only when it changed; keeps typed text, focus, an open Completed
//   oneAtATime(fn)                           run(): one call of fn at a time, at most ONE more asked for meanwhile
//   guarded(set, key, fn)                    fn only when key is not busy; key held until fn has settled
//   sendThenRead({ busy, sent, key, send, read, readNo })   one action; a send that went out stays locked in `sent`
//   pruneSent(sent, data, readNo)            after a GOOD read: frees the rows sent before it began, and the gone
//   pruneErrors(errors, data)                the row errors whose row is still in the answer
//   refusalNotice({ done, what, typed, present })   the toast for a refusal whose row has gone, or ''
//   sentence(s) / readFailure(e)             one sentence ending with a full stop; why a read failed (the stale line)
//
//   LIVE:
//   open({ tab, row }) / close(refocus) / toggle()    the panel; opening it closes Ask, and Ask closes it
//   show({ tab, row }, el)                   a tab, or a row brought into view
//   mount(el, { full }) / unmount(el)        a surface: the panel is one, the #/inbox page is another (inbox-page.js)
//   refresh() / onChange(fn) / data / isOpen
//
// ⚠️ NO INBOX ROUTE ACTS, and nothing here sends a pull request. An answer, a reply and a Retry are paid, exactly
// as on the page they come from; the row says so (inbox-view.js COST). Reading the inbox runs no model.
// ⚠️ A failed refresh keeps the last list and the last count, and says so; a failed action leaves the row as it
// was, with the sentence under it. Nothing is ever assumed to have worked.
;(() => {
  const enc = encodeURIComponent

  // ═══ pure ═══

  /** The route a quick action calls: always the one that action has today. null for anything else. */
  function actionCall(row, what, value) {
    if (!row) return null
    const flow = `/api/flows/${enc(row.flowId)}`
    const session = `/api/sessions/${enc(row.sessionId)}/reply`
    const suggestion = `/api/insight/suggestions/${enc(row.suggestionId)}`
    switch (what) {
      case 'answer': return { url: `${flow}/answer`, body: { node: row.nodeId, answer: value } }
      case 'retry': return { url: `${flow}/deliver`, body: { node: row.nodeId } }
      case 'reply': return { url: session, body: { text: value } }
      case 'reply-retry': return { url: session, body: { retry: true } }
      case 'dismiss': return { url: '/api/alerts/dismiss', body: { key: row.alertKey } }
      case 'snooze': return { url: '/api/alerts/snooze', body: { key: row.alertKey } }
      case 'resume': return { url: '/api/heal/resume', body: { collection: row.collection } }
      case 'release': return { url: '/api/heal/release', body: { agent: row.agent } }
      case 'accept': return { url: suggestion, body: { do: 'accept' } }
      case 'reject': return { url: suggestion, body: { do: 'reject', reason: '' } }
      default: return null
    }
  }

  /** Send one action. Never throws: a refusal is the dashboard's own sentence, to say on the row. */
  async function runAction(row, what, value, fetchFn) {
    const call = actionCall(row, what, value)
    if (!call) return { ok: false, error: 'That cannot be done from the inbox. Open it instead.' }
    try {
      const r = await fetchFn(call.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(call.body) })
      const j = await r.json().catch(() => ({}))
      // deliver answers 200 with ok false when the answer still did not reach the agent; ok false with no
      // sentence is still a no (a body that is not JSON at all is the one 200 taken as a yes)
      if (!r.ok || j?.ok === false) return { ok: false, error: j?.error || `It did not work (${r.status}). Try again.` }
      return { ok: true }
    } catch {
      return { ok: false, error: 'Could not reach the dashboard. Check it is running, then try again.' }
    }
  }

  /**
   * Write `html` into `el` only when it changed (an unchanged surface keeps an open question, the scroll and the
   * cursor), and carry what was typed in its [data-key] fields, and the focus on one, over the swap.
   * `openConfirm` (CompletedView.openConfirm): an open Completed question whose row stays is opened again, with the
   * focus on its Completed or Cancel put back; its state is in the DOM, so `waiting 3m` -> `4m` would close it.
   */
  function repaint(el, html, doc, { openConfirm } = {}) {
    if (el._ibHtml === html) return false
    const fields = () => [...el.querySelectorAll('[data-key]')]
    const typed = new Map(fields().map(i => [i.dataset.key, i.value]))
    const active = doc?.activeElement
    const focus = active?.dataset?.key && el.contains(active) ? active.dataset.key : null
    const asked = typeof openConfirm !== 'function' ? [] : [...el.querySelectorAll('.cv-confirm')].filter(b => b.classList.contains('is-open'))
      .map(b => ({ row: b.closest('[data-ib-row]')?.dataset.ibRow, on: ['[data-cv-yes]', '[data-cv-no]'].find(s => active && b.querySelector(s) === active) }))
      .filter(a => a.row != null)
    el._ibHtml = html
    el.innerHTML = html
    for (const i of fields()) {
      if (typed.has(i.dataset.key)) i.value = typed.get(i.dataset.key)
      if (focus && i.dataset.key === focus) i.focus()
    }
    for (const a of asked) {
      const box = [...el.querySelectorAll('[data-ib-row]')].find(li => li.dataset.ibRow === a.row)?.querySelector('.cv-confirm')
      if (!box) continue // its row went: the question goes with it
      openConfirm(box, true, false)
      if (a.on) box.querySelector(a.on)?.focus({ preventScroll: true })
    }
    return true
  }

  /**
   * `fn` (async) made into ONE run at a time: run() while a call is in flight starts nothing, it asks for ONE more
   * call, made when the current one settles however many runs were asked for meanwhile. Each run() resolves when
   * the call that covers it (one that STARTED after it was asked) has settled, and never rejects: a failed call is
   * swallowed here, so the chain goes on and nothing surfaces as an unhandled rejection.
   * Why: the 15-second poll, the read after an action and outputs:change can overlap. Without this an older answer
   * of GET /api/inbox can land after a newer one, and against a slow dashboard the requests pile up.
   */
  function oneAtATime(fn) {
    let busy = false
    let waiting = null // the resolves of the runs the NEXT call covers
    async function loop(batch) {
      busy = true
      while (batch) {
        try {
          await fn()
        } catch (e) {
          // the refresh says its own failure on the page (stale); here it must not break the chain, but a bug
          // thrown while painting must not vanish either: said on the console, when there is one
          window.console?.error?.('Inbox: a refresh failed.', e)
        }
        for (const done of batch) done()
        // handed straight on in the same tick: no gap where a new run() could start a second call alongside
        batch = waiting
        waiting = null
      }
      busy = false
    }
    return () => new Promise(resolve => {
      if (busy) (waiting ||= []).push(resolve)
      else loop([resolve])
    })
  }

  /**
   * Run `fn` for one row only when that row is not already busy: a second press while the first is in flight
   * does nothing and resolves undefined. The key is taken off `set` only once fn has SETTLED, also when it
   * throws or rejects; the failure is not swallowed, it goes on to the caller (act says it on the row).
   * Why: an answer, a reply and a Retry are paid turns. sendThenRead builds on it.
   */
  async function guarded(set, key, fn) {
    if (set.has(key)) return undefined
    set.add(key)
    try {
      return await fn()
    } finally {
      set.delete(key)
    }
  }

  /**
   * One action on one row: `key` is busy from the start of `send` until `read` has settled (a press meanwhile does
   * nothing and resolves undefined). A send that WENT OUT (`ok`) also puts the key in `sent` with `readNo()` as it
   * settled, until pruneSent sees a good read numbered higher: a failed read keeps it locked, since the stale list
   * still shows its question or Retry and a second press would pay again. A refused send frees the row after the read.
   */
  async function sendThenRead({ busy, sent, key, send, read, readNo }) {
    if (sent.has(key)) return undefined
    return guarded(busy, key, async () => {
      const done = await send()
      if (done?.ok) sent.set(key, readNo())
      await read() // ⚠️ inside the guard, on purpose: see act
      return done
    })
  }

  const list = v => (Array.isArray(v) ? v : [])
  const rowKeys = data => new Set([...list(data?.now), ...list(data?.later), ...list(data?.tickets)].map(r => r?.key))

  /**
   * After a GOOD read numbered `readNo`: unlock the sent rows that read covers (sent before it began), and drop those
   * whose row is not in the list (nothing left to lock). Changed IN PLACE: an action in flight holds this Map.
   */
  function pruneSent(sent, data, readNo) {
    const keys = rowKeys(data)
    for (const [k, n] of sent) if (n < readNo || !keys.has(k)) sent.delete(k)
  }

  /**
   * The row errors to keep after a refresh: only those whose row is still in the answer (now, later, tickets).
   * A key that comes back later (session:<id> on its next question) must not show the old refusal.
   */
  function pruneErrors(errors, data) {
    const keys = rowKeys(data)
    return Object.fromEntries(Object.entries(errors || {}).filter(([k]) => keys.has(k)))
  }

  /** The toast after an action, or '': a refusal whose row has gone (and that typed text was not sent); a row still there says it. */
  function refusalNotice({ done, what, typed = false, present }) {
    if (!done || done.ok || present) return ''
    const lost = what === 'reply' ? ' Your reply was not sent.' : typed ? ' Your answer was not sent.' : ''
    return `${sentence(done.error)}${lost}`
  }

  /**
   * InboxView draws `Could not refresh the inbox: <stale> This is the last list.`, so stale is always ONE sentence
   * ending with a full stop, whether it is ours, the dashboard's `error` or an exception's message.
   */
  function sentence(s) {
    const t = String(s ?? '').trim()
    return !t ? 'the dashboard gave no reason.' : /[.!?]$/.test(t) ? t : `${t}.`
  }

  /** Why a read of GET /api/inbox failed, as the stale sentence. By name, not instanceof: a test's errors come from another realm. */
  function readFailure(e) {
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return 'the dashboard did not answer within 30 seconds.' // READ_MS
    if (e?.name === 'TypeError') return 'the dashboard could not be reached.'
    return sentence(e?.message || e)
  }

  const api = { actionCall, runAction, repaint, oneAtATime, guarded, sendThenRead, pruneSent, pruneErrors, refusalNotice, sentence, readFailure, open() {}, close() {}, toggle() {}, refresh() {}, show() {}, mount() {}, unmount() {}, onChange: () => () => {}, data: null, isOpen: false }
  window.Inbox = api
  if (!window.document) return

  // ═══ the page ═══

  const doc = window.document
  const V = window.InboxView
  const POLL_MS = 15_000
  const READ_MS = 30_000 // a read that hangs longer is a failed read (readFailure says so)
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const button = doc.getElementById('pageInbox')
  const panel = doc.createElement('aside')
  panel.id = 'inboxPanel'
  panel.className = 'ib-panel'
  panel.setAttribute('role', 'dialog')
  panel.setAttribute('aria-labelledby', 'ibHead')
  panel.hidden = true
  doc.body.appendChild(panel)

  let data = null // the last good answer of GET /api/inbox
  let stale = '' // why the last refresh failed, as a sentence; '' when it worked
  let tab = 'waiting'
  let filter = 'all'
  let reads = 0 // the number of the last read that began; ui.sent: row key -> `reads` when its action went out
  const ui = { busy: new Set(), sent: new Map(), errors: {} }
  const surfaces = new Map() // element -> { full }
  const listeners = new Set()
  const isOpen = () => !panel.hidden
  const find = key => [...list(data?.now), ...list(data?.later), ...list(data?.tickets), ...list(data?.news)].find(x => x.key === key) || null
  const rowOf = t => {
    const li = t.closest('[data-ib-row]')
    return li ? find(li.dataset.ibRow) : null
  }

  /** The control that has the focus, as a selector to find it again after a redraw (a typed field is repaint's own). */
  function focusSelector(el) {
    const a = doc.activeElement
    if (!a || !el.contains(a) || a.dataset?.key) return null
    const row = a.closest('[data-ib-row]')?.dataset.ibRow
    const within = row ? `[data-ib-row="${CSS.escape(row)}"] ` : ''
    for (const attr of ['data-ib-tab', 'data-ib-chip', 'data-ib-act', 'data-ib-open', 'data-ib-read', 'data-answer']) {
      if (a.hasAttribute(attr)) return `${within}[${attr}="${CSS.escape(a.getAttribute(attr))}"]`
    }
    return null
  }

  function paint() {
    if (button) {
      const html = V.buttonHtml(data?.counts)
      if (button._ibHtml !== html) {
        button._ibHtml = html
        button.innerHTML = html
      }
      const label = V.badge(data?.counts).label
      button.setAttribute('aria-label', label)
      button.title = label
    }
    // a failed refresh keeps the last list; with no list yet, an empty one carries the sentence
    const shown = data ? { ...data, stale } : stale ? { now: [], later: [], tickets: [], news: [], counts: {}, missing: [], stale } : null
    // now is a NUMBER: Shell.ago subtracts it
    const state = { tab, filter, now: Date.now(), ui }
    for (const [el, o] of surfaces) {
      if (el.hidden) continue
      const keep = focusSelector(el)
      const scroll = el.querySelector('.ib-pane')?.scrollTop || 0
      const folded = !!el.querySelector('.ib-fold')?.open
      if (!repaint(el, o.full ? V.pageHtml(shown, state) : V.panelHtml(shown, state), doc, { openConfirm: window.CompletedView?.openConfirm })) continue
      const pane = el.querySelector('.ib-pane')
      if (pane) pane.scrollTop = scroll
      if (folded) el.querySelector('.ib-fold')?.setAttribute('open', '')
      if (keep) el.querySelector(keep)?.focus({ preventScroll: true })
    }
    for (const fn of listeners) fn(data)
  }

  /** One read of GET /api/inbox. Called ONLY through `refresh` (oneAtATime), never directly. */
  async function refreshOnce() {
    const mine = ++reads
    try {
      const r = await fetch('/api/inbox', { signal: AbortSignal.timeout?.(READ_MS) })
      const j = await r.json().catch(() => null)
      if (!r.ok) throw new Error(j?.error || `the dashboard answered ${r.status}.`)
      // a 200 that is not the inbox (a proxy page, an empty body) is not taken for an empty inbox
      if (!j || !Array.isArray(j.now)) throw new Error('the dashboard did not send the inbox.')
      data = j
      stale = ''
      // a refusal goes with its row: a key that comes back later must not show the old one. (ui.busy is NOT
      // pruned: each key there is taken off by guarded itself, and pruning it would free a row mid-action.)
      ui.errors = pruneErrors(ui.errors, j)
      // ONLY a good read unlocks a sent row, and only one that began after its send: a failed one keeps it locked
      pruneSent(ui.sent, j, mine)
    } catch (e) {
      stale = readFailure(e)
    }
    paint()
  }
  // the poll, the read after an action, outputs:change, a mark read and opening the panel all come through here
  const refresh = oneAtATime(refreshOnce)

  /**
   * One quick action on one row: the row is switched off while it runs, a refusal is said under it, then everything
   * reads again. ⚠️ EVERY send for a row comes through here (the answer buttons, the ask text field, the reply form,
   * the act buttons, Retry), so sendThenRead(ui.busy, ui.sent, row.key) is the ONE thing that stops a second paid
   * turn. `typed`: the answer is text the user wrote (form[data-text]); a reply always is.
   */
  async function act(row, what, value, typed = false) {
    if (!row) return
    const key = row.key
    let r
    try {
      r = await sendThenRead({
        busy: ui.busy, sent: ui.sent, key, readNo: () => reads,
        send: async () => {
          delete ui.errors[key]
          paint()
          const done = await runAction(row, what, value, (url, init) => fetch(url, init))
          if (done.ok) {
            // what was typed for this row went out: clear it, or the redraw would carry it into the next question
            for (const el of surfaces.keys()) el.querySelectorAll(`[data-ib-row="${CSS.escape(key)}"] [data-key]`).forEach(i => (i.value = ''))
          } else {
            ui.errors[key] = done.error
          }
          return done
        },
        // ⚠️ STILL busy during this read, and a sent row locked after it until a GOOD read that began after the send:
        // until then the row shows its controls, and a held Enter, a second Yes or a Retry repainted by a poll in
        // flight would send again. refresh is oneAtATime: this run STARTED after the POST settled.
        read: refresh,
      })
      if (r === undefined) return // that row is busy or sent already: a second press does nothing
    } catch (e) {
      // a bug (most likely while painting): the row is no longer busy; the POST may or may not have gone out
      window.console?.error?.('Inbox: an action failed.', e)
      ui.errors[key] = 'Something went wrong in the inbox. Reload the page to see whether it went out.'
    }
    paint() // busy is over: a refused row is drawn live again, a sent one stays off until a later good read
    // a refusal whose row has gone would never be said (pruneErrors dropped it): a toast says it
    const said = refusalNotice({ done: r, what, typed, present: rowKeys(data).has(key) })
    if (said) window.Notifier?.toast(esc(said), { kind: 'info', keep: false })
    if (!r?.ok) return
    // the pages that show the same thing read again now, not 15 seconds later
    window.FlowsView?.load?.()
    window.HumanReview?.refresh?.()
    window.Notifier?.poll?.()
  }

  async function markRead() {
    try {
      const r = await fetch('/api/inbox/read', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j?.error || 'The news could not be marked read. Try again.')
    } catch (e) {
      window.alert?.(e instanceof TypeError ? 'Could not reach the dashboard. Check it is running, then try again.' : e.message)
    }
    refresh()
  }

  /** Where Open goes: the same doors the pages use. */
  function go(o) {
    if (!o) return
    if (o.to === 'flow') return window.FlowsView?.gotoFlow(o.id, o.node || undefined)
    if (o.to === 'hand') return window.FlowsView?.gotoHand(o.id)
    if (o.to === 'session') return window.Shell?.go(`#/agent/${enc(o.id)}`)
    if (o.to === 'ticket') return window.FactoryView?.gotoTicket(o.id)
    if (o.to === 'ask') return window.Shell?.drawer?.open()
    if (o.to === 'page' && /^#\//.test(o.href || '')) return window.Shell?.go(o.href)
  }

  /** A tab, or a row brought into view with the focus on its title. `el` is the surface to look in (the panel by default). */
  function show({ tab: t, row, focusTab } = {}, el = panel) {
    if (t === 'news' || t === 'waiting') tab = t
    if (row) {
      tab = 'waiting'
      filter = 'all'
    }
    paint()
    if (row) {
      const li = el.querySelector(`[data-ib-row="${CSS.escape(row)}"]`)
      li?.scrollIntoView?.({ block: 'nearest' })
      li?.querySelector('.ib-title')?.focus?.({ preventScroll: true })
    } else if (focusTab) {
      el.querySelector('[role="tab"][aria-selected="true"]')?.focus()
    }
  }

  function open(o = {}) {
    window.Shell?.drawer?.close() // one side panel at a time
    panel.hidden = false
    doc.body.classList.add('inbox-open')
    button?.setAttribute('aria-expanded', 'true')
    show({ ...o, focusTab: !o.row })
    refresh()
  }

  function close(refocus = false) {
    if (panel.hidden) return
    panel.hidden = true
    doc.body.classList.remove('inbox-open')
    button?.setAttribute('aria-expanded', 'false')
    if (refocus) button?.focus()
  }

  function onClick(e, el) {
    const t = e.target
    if (!t?.closest) return
    const full = !!surfaces.get(el)?.full
    if (t.closest('[data-ib-close]')) return close(true)
    if (t.closest('[data-ib-all]')) return void (full || close(false)) // the link itself goes to #/inbox
    const tabBtn = t.closest('[data-ib-tab]')
    if (tabBtn) return show({ tab: tabBtn.dataset.ibTab, focusTab: true }, el)
    const chip = t.closest('[data-ib-chip]')
    if (chip) {
      filter = chip.dataset.ibChip
      return paint()
    }
    if (t.closest('[data-ib-read]')) return void markRead()
    // Dismiss, Snooze, Resume, Release, Accept, Reject, Retry (deliver) and a reply's Retry: through act's guard
    const actBtn = t.closest('[data-ib-act]')
    if (actBtn) return void act(rowOf(actBtn), actBtn.dataset.ibAct)
    // a yes/no question's two buttons (FlowBoard.askControls): through act's guard
    const answer = t.closest('[data-answer]')
    if (answer && rowOf(answer)) {
      e.stopPropagation() // an answer button carries data-node: no page under the panel may read it as its own
      return void act(rowOf(answer), 'answer', answer.dataset.answer)
    }
    const opener = t.closest('[data-ib-open]')
    if (opener) {
      const item = find(opener.dataset.ibOpen)
      if (!full) close(false)
      return go(item?.open)
    }
  }

  function onSubmit(e) {
    // every form in an inbox surface is the inbox's own: never a native submit (a page reload), even when its row
    // has gone from the data
    e.preventDefault()
    // BOTH forms of a question are form[data-text]: a text question's one field, and the "Or write your own
    // answer" field under a yes/no question's buttons (FlowBoard.askControls). Through act's guard.
    const text = e.target.closest?.('form[data-text]')
    if (text && rowOf(text)) {
      e.stopPropagation()
      const value = String(new FormData(text).get('answer') || '').trim()
      if (value) act(rowOf(text), 'answer', value, true)
      return
    }
    // a waiting session's reply: through act's guard
    const reply = e.target.closest?.('form[data-ib-reply]')
    if (!reply) return
    e.stopPropagation()
    const area = reply.querySelector('textarea')
    const value = area.value.trim()
    if (!value) return area.focus()
    act(rowOf(reply), 'reply', value)
  }

  function onKey(e, el) {
    const t = e.target
    // Enter sends a reply, Shift+Enter adds a line
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && t.closest?.('form[data-ib-reply] textarea')) {
      e.preventDefault()
      return t.closest('form').requestSubmit()
    }
    // the tabs are real tabs: the arrow keys move between the two
    if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && t.closest?.('[role="tab"]')) {
      e.preventDefault()
      show({ tab: tab === 'waiting' ? 'news' : 'waiting', focusTab: true }, el)
    }
  }

  /** A surface is painted on every change and has its clicks handled: the panel, and the #/inbox page. */
  function mount(el, { full = false } = {}) {
    if (!el) return
    surfaces.set(el, { full })
    if (!el._ibWired) {
      el._ibWired = true
      el.addEventListener('click', e => onClick(e, el))
      el.addEventListener('submit', e => onSubmit(e))
      el.addEventListener('keydown', e => onKey(e, el))
    }
    paint()
  }
  function unmount(el) {
    surfaces.delete(el)
    delete el._ibHtml // its markup is no longer ours to know: the next mount writes it again, whatever is there
  }
  function onChange(fn) {
    listeners.add(fn)
    return () => listeners.delete(fn)
  }

  mount(panel, { full: false })
  button?.addEventListener('click', () => (isOpen() ? close(false) : open()))
  // On window, bubble: after every page's own Escape (a modal, a popover). One Escape closes one thing.
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !isOpen() || e.defaultPrevented) return
    e.preventDefault()
    close(true)
  })
  // Ask opened (the rail, the palette, a key): the inbox gives way, so only one side panel shows
  const drawer = doc.getElementById('drawer')
  if (drawer && window.MutationObserver) new window.MutationObserver(() => !drawer.hidden && close(false)).observe(drawer, { attributes: true, attributeFilter: ['hidden'] })
  // a sign-off made anywhere (the Completed tick is completed-view.js's own): the output row goes at once
  doc.addEventListener('outputs:change', () => refresh())

  Object.assign(api, { open, close, toggle: () => (isOpen() ? close(false) : open()), refresh, show, mount, unmount, onChange })
  Object.defineProperty(api, 'data', { get: () => data })
  Object.defineProperty(api, 'isOpen', { get: isOpen })
  paint()
  doc.addEventListener('DOMContentLoaded', () => refresh())
  setInterval(() => refresh(), POLL_MS)
})()
