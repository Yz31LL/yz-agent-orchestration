// The Page tab of an opened flow (flows.js): ONE page the flow's agent wrote for it (flow-page.mjs), shown in a frame
// it cannot get out of. The page is agent-written HTML with its own script, so this file treats it as hostile:
//   - the frame's sandbox allows scripts and NOTHING else. With no allowance to share this origin the page runs in an
//     origin of its own: no cookies, no storage, no reading of this page, and a request it sends is another site's.
//     The route's own headers say the same and cut the network (page-lock.mjs PAGE_HEADERS).
//   - this page never listens for messages from the frame and never sends it any. There is no channel at all: the
//     theme travels in the frame's address, and a newer page is a new address.
//   - the title, the by line, the agent and a request error come from a flow file an agent wrote: all are escaped.
// Spec: docs/superpowers/specs/2026-12-23-flow-page-design.md, section 3.
//
//   model(f, { theme, readonly })      PURE: what the tab shows
//   stageStep(prev, m)                 PURE: what to do with the frame: 'drop' | 'load' | 'keep' | 'wait'
//   frameHtml(m), chromeHtml(m, o)     PURE: the frame, and the lines and buttons above it
//   chromeSig(m, o)                    PURE: everything a redraw of those lines depends on, the clock left out
//   fill(root, f, { readonly })        draw or refresh the tab (flows.js renderOpened, every 15 s while it is on show)
//   leave(root)                        the tab was left: the frame is removed, so a deck does not keep running unseen
;(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const NOTE_MAX = 500 // flow-page.mjs PAGE_NOTE_MAX: the route refuses a longer note
  const time = t => { const n = Date.parse(t || ''); return Number.isFinite(n) ? n : null }

  // ═══ the model ═══

  /** What became of the user's last request: null when none was made, or the page on show was written after it. */
  function request(out, page) {
    const asked = time(out.pageRequestedAt)
    if (asked === null) return null
    const written = page ? time(page.at) : null
    if (written !== null && written >= asked) return null
    const again = !!page // an older page is still shown: the line says a NEW one was asked for
    if (out.pageRequestError) return { state: 'failed', again, at: out.pageRequestedAt, why: String(out.pageRequestError) }
    if (out.pageRequestSentAt) return { state: 'sent', again, at: out.pageRequestSentAt, why: '' }
    return { state: 'asked', again, at: out.pageRequestedAt, why: '' }
  }

  function model(f, { theme = 'light', readonly = false } = {}) {
    const out = f?.output || {}
    const p = out.page
    const record = p && typeof p === 'object' && typeof p.title === 'string' && time(p.at) !== null
      ? { title: p.title, by: typeof p.by === 'string' ? p.by : '', at: p.at, bytes: Number(p.bytes) || 0 }
      : null
    // A deleted flow (opened from the flow archive): the route answers 404 for it, so a frame would show an error and
    // the probe would call the kept file missing. No frame, no request: its file comes back with a restore.
    const deleted = !!f?.deletedAt
    const page = deleted ? null : record
    const mode = theme === 'dark' ? 'dark' : 'light'
    return {
      id: f.id,
      agent: typeof f.agent === 'string' ? f.agent : '',
      page,
      // v: only so the browser asks again after a new page is written. theme: the page reads it from its own address.
      src: page ? `/api/flows/${encodeURIComponent(f.id)}/page?v=${encodeURIComponent(page.at)}&theme=${mode}` : '',
      key: page ? `${f.id}|${page.at}|${mode}` : '',
      request: deleted ? null : request(out, page),
      canAsk: !readonly && !deleted,
      kept: deleted && !!record, // a deleted flow's page, kept in data/pages/ for a restore
    }
  }

  /**
   * What to do with the frame when the tab is drawn again. `prev`: { key, presenting } as last drawn.
   *   'drop'  there is no page: no frame
   *   'load'  a first frame, a newer page, or another theme
   *   'keep'  the same page: the refresh must not restart a deck
   *   'wait'  something changed while presenting: nothing is replaced mid-talk, fill runs again when presenting ends
   */
  function stageStep(prev, m) {
    if (!m.page) return prev?.presenting ? 'wait' : 'drop'
    if (!prev?.key) return 'load'
    if (prev.key === m.key) return 'keep'
    return prev.presenting ? 'wait' : 'load'
  }

  // ═══ html ═══

  // The ONE frame. Scripts are the only thing its sandbox allows, and it is given no feature policy of its own.
  const frameHtml = m => (m.page
    ? `<iframe class="fp-frame" sandbox="allow-scripts" referrerpolicy="no-referrer" src="${esc(m.src)}" title="${esc(`Page: ${m.page.title}`)}"></iframe>`
    : '')
  // the bar is the dashboard's own, above the frame: shown only when the stage fills the window (full screen refused)
  const stageHtml = m => `<div class="fp-bar" hidden><span class="fp-bar-t">${esc(m.page.title)}</span><button type="button" data-page-close>Close</button></div>${frameHtml(m)}`

  const when = (iso, now) => `<span class="fp-when" data-ago="${esc(iso)}">${esc(window.Shell.ago(iso, now))}</span>`

  function stateHtml(r, agent, now) {
    if (!r) return ''
    const what = r.again ? 'A new page was asked for' : 'A page was asked for'
    const who = esc(agent || 'the agent')
    if (r.state === 'failed') return `<p class="fp-state" data-state="failed" role="status">${what} but not delivered: ${esc(r.why)}</p>`
    if (r.state === 'sent') return `<p class="fp-state" data-state="sent" role="status">${what} and delivered to ${who}. ${when(r.at, now)}</p>`
    return `<p class="fp-state" data-state="asked" role="status">${what}. It has not reached ${who} yet. ${when(r.at, now)}</p>`
  }

  const FORM = `<form class="fp-req" data-page-form hidden>
      <input name="note" maxlength="${NOTE_MAX}" placeholder="What should it show? (optional)" aria-label="A note for the agent">
      <button type="submit" class="primary">Send</button><button type="button" class="link" data-page-cancel>Cancel</button>
      <p class="small warn fp-req-error" hidden></p></form>`

  /** The lines and buttons above the frame. `missing`: the record is there but the route answered 404. */
  function chromeHtml(m, { missing = false, now = Date.now() } = {}) {
    const said = stateHtml(m.request, m.agent, now)
    const form = m.canAsk ? FORM : ''
    if (!m.page || missing) {
      const line = m.kept
        ? '<p class="fp-none">This flow is deleted; its page comes back if you restore it.</p>'
        : missing
        ? '<p class="fp-none warn">The page file of this flow is missing.</p>'
        : `<p class="fp-none">This flow has no page yet.${m.canAsk ? ' Its agent writes one when you ask: a diagram, a deck, a board, whatever fits the work.' : ''}</p>`
      const ask = m.canAsk ? '<p class="fp-acts"><button type="button" class="primary" data-page-request aria-expanded="false">Request a page</button></p>' : ''
      return `${line}${said}${ask}${form}`
    }
    const by = m.page.by ? `by ${esc(m.page.by)} · ` : ''
    const again = m.canAsk ? '<button type="button" class="link" data-page-request aria-expanded="false">Ask for a new one</button>' : ''
    return `<div class="fp-head"><h3 class="fp-title">${esc(m.page.title)}</h3><span class="fp-by">${by}${when(m.page.at, now)}</span>` +
      `<span class="fp-acts"><button type="button" class="primary" data-page-present>Present</button>${again}</span></div>${said}${form}`
  }

  const chromeSig = (m, { missing = false } = {}) =>
    JSON.stringify([m.page, m.request && [m.request.state, m.request.again, m.request.at, m.request.why], m.canAsk, m.agent, !!missing, !!m.kept])

  // ═══ fill ═══

  const state = new WeakMap() // root -> { flow, readonly, key, presenting, missing, sig }
  let live = null // the root on show: a theme switch finds the tab through it
  let presentingRoot = null // the root whose stage is presenting: the end of full screen is applied to THAT one
  let wired = false
  const themeNow = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')
  // PURE. flows.js hides the panel (and calls leave) when another tab is chosen, and rebuilds the opened card, root
  // included, when another flow is opened. A request or a theme change that lands after either must draw nothing:
  // no frame back in a tab that was left, and no `live` pointing at a root that is gone.
  const onShow = root => !!root && root.isConnected === true && root.hidden !== true
  const refill = (root, st) => { if (st?.flow && onShow(root)) fill(root, st.flow, { readonly: st.readonly }) }

  function fill(root, f, { readonly = false } = {}) {
    if (!f || !onShow(root)) return
    wire()
    let st = state.get(root)
    if (!st) {
      st = { key: '', presenting: false, missing: false, sig: null }
      state.set(root, st)
      root.innerHTML = '<div class="fp-chrome"></div><div class="fp-stage" hidden></div>'
      bind(root)
    }
    st.flow = f
    st.readonly = readonly
    live = root
    const m = model(f, { theme: themeNow(), readonly })
    const step = stageStep(st, m)
    if (step === 'drop') clearStage(root, st)
    else if (step === 'load') {
      const stage = root.querySelector('.fp-stage')
      stage.innerHTML = stageHtml(m)
      stage.hidden = false
      st.key = m.key
      st.missing = false
      void probe(root, st, m)
    }
    // 'keep' and 'wait' leave the frame exactly as it is
    drawChrome(root, st, m)
  }

  function drawChrome(root, st, m) {
    const box = root.querySelector('.fp-chrome')
    const now = Date.now()
    const sig = chromeSig(m, { missing: st.missing })
    if (sig === st.sig) {
      // only the clock moved: the times alone, so a note being typed and the focus are kept
      for (const el of box.querySelectorAll('[data-ago]')) el.textContent = window.Shell.ago(el.dataset.ago, now)
      return
    }
    st.sig = sig
    const old = box.querySelector('[data-page-form]')
    const typed = old && !old.hidden ? old.elements.note.value : null
    box.innerHTML = chromeHtml(m, { missing: st.missing, now })
    const form = box.querySelector('[data-page-form]')
    if (form && typed !== null) { form.hidden = false; form.elements.note.value = typed }
    sync(root)
  }

  function sync(root) {
    const form = root.querySelector('[data-page-form]')
    root.querySelector('[data-page-request]')?.setAttribute('aria-expanded', String(!!form && !form.hidden))
  }

  /** The record can outlive its file (a data folder tidied by hand). The route then answers 404, and a frame cannot say so. */
  async function probe(root, st, m) {
    try {
      const r = await fetch(m.src, { method: 'HEAD' })
      if (r.status !== 404 || st.key !== m.key || st.presenting) return
      const stage = root.querySelector('.fp-stage')
      stage.innerHTML = ''
      stage.hidden = true
      st.missing = true // the key stays, so the refresh does not load and probe again every 15 s
      drawChrome(root, st, m)
    } catch {} // offline: the frame shows the browser's own error inside its edge
  }

  function clearStage(root, st) {
    const stage = root.querySelector('.fp-stage')
    if (!stage) return
    if (document.fullscreenElement === stage) void document.exitFullscreen().catch(() => {})
    stage.classList.remove('is-presenting', 'is-filling')
    stage.innerHTML = ''
    stage.hidden = true
    st.key = ''
    st.presenting = false
    st.missing = false
    if (presentingRoot === root) presentingRoot = null
  }

  function leave(root) {
    const st = root && state.get(root)
    if (!st) return
    clearStage(root, st)
    if (live === root) live = null
  }

  // ═══ present ═══

  /** The dashboard puts the STAGE full screen: the page cannot ask for that itself (page-lock.mjs withholds it). */
  async function present(root, st) {
    const stage = root.querySelector('.fp-stage')
    const frame = stage.querySelector('.fp-frame')
    if (!frame || st.presenting) return
    st.presenting = true
    presentingRoot = root
    try {
      await stage.requestFullscreen()
      stage.classList.add('is-presenting')
    } catch {
      // refused (a browser setting, an editor's preview pane): fill the window instead, under a bar of the dashboard's own
      stage.classList.add('is-filling')
      stage.querySelector('.fp-bar').hidden = false
    }
    frame.focus() // the arrow keys of a deck go to the page
  }

  function endPresent(root, st) {
    if (!st?.presenting) return
    st.presenting = false
    if (presentingRoot === root) presentingRoot = null
    const stage = root.querySelector('.fp-stage')
    stage.classList.remove('is-presenting', 'is-filling')
    const bar = stage.querySelector('.fp-bar')
    if (bar) bar.hidden = true
    if (document.fullscreenElement === stage) void document.exitFullscreen().catch(() => {})
    refill(root, st) // a newer page or another theme waited for this
    root.querySelector('[data-page-present]')?.focus()
  }

  // ═══ the handlers ═══

  /** Once, the first time a tab is drawn: never when the file loads, which a test does with no document. */
  function wire() {
    if (wired) return
    wired = true
    // Esc, or the browser's own exit, ends full screen without a click here. It ends the root that is presenting,
    // which the tab last drawn need not be.
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && presentingRoot) endPresent(presentingRoot, state.get(presentingRoot)) })
    // the theme has no event of its own: theme.js sets <html data-theme>. A page follows it by loading again.
    new MutationObserver(() => { if (live) refill(live, state.get(live)) })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  }

  function bind(root) {
    root.addEventListener('click', e => {
      const st = state.get(root)
      if (e.target.closest('[data-page-present]')) return void present(root, st)
      if (e.target.closest('[data-page-close]')) return endPresent(root, st)
      const form = root.querySelector('[data-page-form]')
      if (!form) return
      if (e.target.closest('[data-page-request]')) {
        form.hidden = !form.hidden
        if (!form.hidden) form.elements.note.focus()
      } else if (e.target.closest('[data-page-cancel]')) {
        // Cancel sits inside the form it hides: the focus goes back to the button that opened it, not to the page body
        form.hidden = true
        root.querySelector('[data-page-request]')?.focus()
      } else return
      sync(root)
    })
    root.addEventListener('submit', e => {
      const form = e.target.closest('[data-page-form]')
      if (!form) return
      e.preventDefault()
      void send(root, form)
    })
    // Filling the window: Esc closes while the focus is on the dashboard's bar. Inside the frame the keys belong to
    // the page, which is why the bar has a Close button.
    root.addEventListener('keydown', e => {
      const st = state.get(root)
      if (e.key !== 'Escape' || !st?.presenting) return
      e.stopPropagation()
      endPresent(root, st)
    })
  }

  /** POST the request; for a flow of the chat agent the text goes into the Ask drawer for the user to send. */
  async function send(root, form) {
    const st = state.get(root)
    if (!st?.flow) return
    const flow = st.flow
    // The chrome can be redrawn while the request is out (the 15 s refresh, a theme switch), rebuilding the form with
    // the typed note in it. So after the await every element is looked up again from the root, and any may be gone.
    const current = () => {
      const f = root.querySelector('[data-page-form]')
      return { form: f, button: f?.querySelector('[type="submit"]'), error: f?.querySelector('.fp-req-error') }
    }
    const note = form.elements.note.value.trim()
    const button = form.querySelector('[type="submit"]')
    const error = form.querySelector('.fp-req-error')
    if (button) button.disabled = true
    if (error) error.hidden = true
    try {
      const r = await fetch(`/api/flows/${encodeURIComponent(flow.id)}/request-page`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(note ? { note } : {}),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || `Failed (${r.status})`)
      const open = current().form
      if (open) { open.hidden = true; open.reset() }
      sync(root)
      if (j.via === 'chat') return void window.FactoryChat?.prefill(j.text)
      // the tab says asked at once; the route cleared the last outcome, so this copy does too
      flow.output = { ...flow.output, pageRequestedAt: j.pageRequestedAt, pageRequestSentAt: null, pageRequestError: null }
      fill(root, flow, { readonly: st.readonly }) // draws nothing when the tab was left meanwhile
      window.FlowsView?.load()
    } catch (err) {
      const shown = current().error
      if (shown) { shown.textContent = err.message; shown.hidden = false }
    } finally {
      const submit = current().button
      if (submit) submit.disabled = false
    }
  }

  window.FlowPage = { model, stageStep, frameHtml, chromeHtml, chromeSig, onShow, fill, leave }
})()
