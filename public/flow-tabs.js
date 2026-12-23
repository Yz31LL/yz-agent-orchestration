// The views of an opened flow, as tabs on its title row (flows.js draws them):
//   Output   the story, one picture, how to test it, and Details folded away (flow-output.js)
//   Explain  a walkthrough, one slide at a time: what and why, before and after, how it works,
//            its path through the agents, the QA result (flow-explain.js, flow-explain-view.js)
//   Page     ONE page the flow's agent wrote when asked, in a locked frame (flow-page.js). Never on a solo flow.
//   Status   what is built, missing and waiting on you, row by row (flow-status.js)
//   Process  the chart of how it got there (flow-chart.js)
//   Live     a solo walkthrough only (flow-live.js): what the session did, step by step, as it works. A solo
//            flow's tabs are Live, Output, Status and Process: it has no route and no QA result to Explain.
//
//   tabs(current, f)       the tab buttons of flow `f` (role tab, one in the tab order)
//   step(view, by, f)      the view `by` places along `f`'s tabs, wrapping (the Left and Right keys)
//   fit(view, f, { fresh }) the view to open `f` on: Live for a solo flow opened fresh, never a tab it lacks
//   view.get / set         the remembered choice, localStorage `flows.view` (JSON like
//                          flows.js's other `flows.` keys); anything unreadable is Output; Live and Page are never remembered
;(() => {
  const VIEWS = ['output', 'explain', 'page', 'status', 'process']
  const SOLO_VIEWS = ['live', 'output', 'status', 'process']
  // The tabs a choice is remembered for. Not Live (a solo flow only), and not Page: most flows have no page, and a
  // flow must never open by itself onto an empty tab.
  const KEPT = ['output', 'explain', 'status', 'process']
  const NAMES = { live: 'Live', output: 'Output', explain: 'Explain', page: 'Page', status: 'Status', process: 'Process' }
  const KEY = 'flows.view'
  const viewsOf = f => (f?.solo ? SOLO_VIEWS : VIEWS)

  const view = {
    get() {
      try {
        const v = JSON.parse(localStorage.getItem(KEY))
        return KEPT.includes(v) ? v : 'output'
      } catch { return 'output' }
    },
    // only a remembered tab is stored: a solo flow always opens on Live, and Page is opened by hand
    set(v) { try { if (KEPT.includes(v)) localStorage.setItem(KEY, JSON.stringify(v)) } catch {} },
  }

  const tabs = (current, f) =>
    `<div class="fl-tabs" role="tablist" aria-label="View">${viewsOf(f).map(v => {
      const name = NAMES[v]
      return `<button type="button" role="tab" id="flTab${name}" aria-controls="flPanel${name}" aria-selected="${v === current}" tabindex="${v === current ? 0 : -1}" data-view="${v}">${name}</button>`
    }).join('')}</div>`

  const step = (v, by, f) => {
    const list = viewsOf(f)
    return list[(list.indexOf(v) + by + list.length) % list.length]
  }

  /** The view to show `f` in when `v` was asked for. `fresh`: opened with no tab or step asked for by name. */
  const fit = (v, f, { fresh = false } = {}) => {
    const list = viewsOf(f)
    if (f?.solo && fresh) return 'live'
    return list.includes(v) ? v : list[0]
  }

  window.FlowTabs = { VIEWS, SOLO_VIEWS, tabs, step, fit, view }
})()
