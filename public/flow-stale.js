// Close stale flows on the Flows board (stale-routes.mjs on the server): a quiet button above the open flows, shown
// only when open or blocked flows have been untouched for more than FlowBoard.STALE_DAYS, an inline confirm
// (role=alertdialog, Keep them is the safe choice and takes the focus), one request, and a toast with Undo (notify.js
// hands the action back to reopen).
//
//   barHtml(n, { confirming })   PURE: the button, or the confirm question, for n stale flows ('' for none)
//   close() / reopen(ids)        the two calls, then FlowsView.load(); true when it went through
;(() => {
  const DAYS = window.FlowBoard?.STALE_DAYS ?? 3 // the board's one stale rule, also sent to the server through close()
  const flows = n => `${n} ${n === 1 ? 'flow' : 'flows'}`

  // The button (with its hover text), or, while `confirming`, the question with Keep them first and Mark them as done.
  function barHtml(n, { confirming = false } = {}) {
    if (!n) return ''
    if (confirming) {
      return '<div class="fl-stale" role="alertdialog" aria-labelledby="flStaleQ">' +
        `<p id="flStaleQ">Mark ${flows(n)} untouched for over ${DAYS} days as done? You can undo this.</p>` +
        '<button type="button" data-stale-keep>Keep them</button>' +
        '<button type="button" data-stale-confirm>Mark them as done</button></div>'
    }
    return `<div class="fl-stale"><button type="button" class="fl-stale-btn" data-stale-open title="Marks every open flow untouched for over ${DAYS} days as done. You can undo it.">Close ${n} stale ${n === 1 ? 'flow' : 'flows'}</button></div>`
  }

  // POST one request; resolves { ok, j } and never rejects.
  async function post(url, body) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      return { ok: r.ok, j: await r.json().catch(() => ({})) }
    } catch {
      return { ok: false, j: {} }
    }
  }
  // A failed request in plain words, never the server's raw text.
  const refused = what => window.Notifier?.toast(`Could not ${what}. Check the dashboard is still running, then try again.`, { kind: 'info', keep: false })

  // Close the stale flows; the toast offers Undo. Not kept in the alerts history: it is your own act.
  async function close() {
    const r = await post('/api/flows/close-stale', { olderThanDays: DAYS })
    if (!r.ok) return refused('close the stale flows'), false
    const ids = Array.isArray(r.j.ids) ? r.j.ids : []
    if (!ids.length) window.Notifier?.toast('No stale flows to close.', { kind: 'info', keep: false })
    else window.Notifier?.toast(`Closed ${ids.length} stale ${ids.length === 1 ? 'flow' : 'flows'}.`, { kind: 'info', action: { label: 'Undo', kind: 'reopen-stale', ids }, keep: false })
    window.FlowsView?.load()
    return true
  }

  // Undo a close: the flows come back as they were, except any that changed since.
  async function reopen(ids) {
    const r = await post('/api/flows/reopen-stale', { ids })
    if (!r.ok) return refused('bring the flows back'), false
    const back = Array.isArray(r.j.ids) ? r.j.ids.length : 0
    const left = (ids?.length || 0) - back
    window.Notifier?.toast(`Reopened ${flows(back)}.${left > 0 ? ` ${left} had changed since, so ${left === 1 ? 'it' : 'they'} stayed as ${left === 1 ? 'it is' : 'they are'}.` : ''}`, { kind: 'info', keep: false })
    window.FlowsView?.load()
    return true
  }

  window.FlowStale = { barHtml, close, reopen }
})()
