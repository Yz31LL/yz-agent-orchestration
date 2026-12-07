// Dismiss a question: the small × in the top right corner of every open question (a Human review row, the opened
// flow's Story line and its Status row). POST /api/flows/<id>/dismiss { node } closes the ask without answering it
// (factory-routes.mjs), a toast offers Undo (POST .../undismiss), and every count and list refreshes.
//
//   button(flowId, nodeId, title)  the × button: aria-label "Dismiss: <question>", a spinner while it is sent
//   error(flowId, nodeId)          the plain message under a question whose dismiss failed, or ''
//   handle(event)                  a click listener calls it first: true when the click was a × or an Undo
//   undo(flowId, nodeId)           the toast's Undo (notify.js runAction kind 'undismiss')
//   problem(status, body)          PURE: the words a failed request is shown with (never raw error text)
//
// Each place draws button() and error() inside its question and calls handle() from its own click listener (the
// Human review box stops clicks from reaching the document, so a page-wide listener would never see them there).
;(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const enc = encodeURIComponent
  const GENERIC = 'Could not dismiss this question. Check the dashboard is still running, then try again.' // network or unexpected failures
  const UNDO_FAILED = 'Could not bring the question back. Refresh the page, then try again.' // a failed Undo
  const TOAST_MAX = 80 // characters of the question the Undo toast repeats
  const CROSS = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'
  const SPIN = '<span class="spin" aria-hidden="true"></span>'

  const state = new Map() // `${flowId}:${nodeId}` -> { phase: 'sending' | 'error', error? }, for this page's life
  const key = (flowId, nodeId) => `${flowId}:${nodeId}`

  // The words a failed request is shown with: the server's own plain sentence for a known refusal, else a generic one.
  function problem(status, body) {
    const said = typeof body?.error === 'string' ? body.error.trim() : ''
    return (status === 404 || status === 409) && said ? said : GENERIC
  }

  // The × button for one question card: a real button, named after its question, a spinner while it is sent.
  function button(flowId, nodeId, title) {
    const busy = state.get(key(flowId, nodeId))?.phase === 'sending'
    return `<button type="button" class="q-dismiss" data-dismiss="${esc(flowId)}" data-dismiss-node="${esc(nodeId)}"` +
      ` aria-label="${esc(`Dismiss: ${String(title ?? '').replace(/\s+/g, ' ').trim()}`)}" title="Dismiss"${busy ? ' aria-disabled="true"' : ''}>${busy ? SPIN : CROSS}</button>`
  }

  // The message under a card whose dismiss failed, or ''.
  function error(flowId, nodeId) {
    const st = state.get(key(flowId, nodeId))
    return st?.phase === 'error' ? `<p class="q-dismiss-error" role="alert">${esc(st.error)}</p>` : ''
  }

  // POST one dismiss action; resolves { ok } or { ok: false, status, body } and never rejects.
  async function post(flowId, action, nodeId) {
    try {
      const r = await fetch(`/api/flows/${enc(flowId)}/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ node: nodeId }) })
      const body = await r.json().catch(() => ({}))
      return r.ok ? { ok: true, body } : { ok: false, status: r.status, body }
    } catch {
      return { ok: false, status: 0, body: null }
    }
  }

  // Every place that counts or lists questions reads again now, not on its next poll.
  function refresh() {
    window.HumanReview?.refresh?.()
    window.FlowsView?.reload?.()
    window.Notifier?.poll?.()
  }

  // Shows the button's state at once, before any redraw: the spinner while it is sent, the × again after.
  function paint(btn, busy) {
    if (!btn?.isConnected) return
    if (busy) btn.setAttribute('aria-disabled', 'true')
    else btn.removeAttribute('aria-disabled')
    btn.innerHTML = busy ? SPIN : CROSS
  }

  // Puts the failure message on the card the button sits in (once), until the next redraw draws it from `state`.
  function showError(btn, message) {
    const card = btn?.isConnected ? btn.parentElement : null
    if (!card) return
    card.querySelector(':scope > .q-dismiss-error')?.remove()
    card.insertAdjacentHTML('beforeend', `<p class="q-dismiss-error" role="alert">${esc(message)}</p>`)
  }

  // Dismisses one question: spinner, POST, then a toast with Undo, or the plain message on the card.
  async function dismiss(flowId, nodeId, title, btn = null) {
    const k = key(flowId, nodeId)
    if (state.get(k)?.phase === 'sending') return false
    state.set(k, { phase: 'sending' })
    btn?.parentElement?.querySelector(':scope > .q-dismiss-error')?.remove()
    paint(btn, true)
    const r = await post(flowId, 'dismiss', nodeId)
    if (!r.ok) {
      const message = problem(r.status, r.body)
      state.set(k, { phase: 'error', error: message })
      paint(btn, false)
      showError(btn, message)
      return false
    }
    state.delete(k)
    const q = String(title || '').trim()
    const short = q.length > TOAST_MAX ? `${q.slice(0, TOAST_MAX - 1).trimEnd()}…` : q
    window.Notifier?.toast(`Dismissed${short ? `: ${esc(short)}` : ' the question'}`, { kind: 'info', action: { label: 'Undo', kind: 'undismiss', flowId, nodeId }, keep: false })
    refresh()
    return true
  }

  // The Undo: the question waits again as it was; nothing is sent to the agent.
  async function undo(flowId, nodeId) {
    const r = await post(flowId, 'undismiss', nodeId)
    if (!r.ok) window.Notifier?.toast(esc(UNDO_FAILED), { kind: 'info', keep: false })
    refresh()
    return r.ok
  }

  // A card's click: true when it was a × (dismissed here) or an Undo button on a dismissed line.
  function handle(e) {
    const t = e?.target
    const back = t?.closest?.('[data-undismiss]')
    if (back) {
      e.preventDefault()
      e.stopPropagation()
      void undo(back.dataset.undismiss, back.dataset.undismissNode)
      return true
    }
    const btn = t?.closest?.('[data-dismiss]')
    if (!btn) return false
    e.preventDefault()
    e.stopPropagation()
    if (btn.getAttribute('aria-disabled') === 'true') return true
    const title = String(btn.getAttribute('aria-label') || '').replace(/^Dismiss: /, '')
    void dismiss(btn.dataset.dismiss, btn.dataset.dismissNode, title, btn)
    return true
  }

  window.QuestionDismiss = { button, error, handle, dismiss, undo, problem }
})()
