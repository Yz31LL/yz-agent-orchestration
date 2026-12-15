// Where a box of the Agents diagram (#/agents) sits in its layer when the layers alone do not say: the user's row, and
// a box drawn BESIDE another. Split out of pipeline-layout.js along this seam (it lays out the layers and the arrows
// and calls these); load this file before it (index.html). Pure: no DOM, so the layout tests run it in a vm.
//
//   PipelineRows.moveBeside(nodes, edges, rank)   helper id -> partner id; moves each helper into its partner's layer
//                                                 in `rank` (in place), and closes up a layer the move left empty
//   PipelineRows.anchorsOf(nodes, edges, rank)    id -> the ids in the layer before that send it work (the user's row)
//   PipelineRows.alignRows(layers, box, anchors, beside, opts)   places them; returns the cross span [lo, hi] they need
//   PipelineRows.sideArrow(helper, partner, opts) { d, head, label }: the dashed `assists` arrow between the two
//
// ═══ THE USER'S ROW ═══ A box that only `no code changes` lanes reach (every forward arrow into it is a skip: the
// Human task box, and Senior after it, pipeline.mjs) sits level with the FIRST box that sends it work from the layer
// before (Agent 1; Human task for Senior), so Agent 1 -> Human task -> Senior reads straight across one row. The
// other boxes of its layer keep the place they would have alone (QA level with the middle producer, Security with
// QA), moved past it only when they would touch it (alignRows). With one producer that may make the diagram one box
// taller left to right; top to bottom (a phone) the width is fixed, so a layer that cannot fit that way is laid out as
// before, the user's box first. The `no code changes` arrows into Human task carry ONE label, on the outermost lane.
//
// ═══ BESIDE ═══ An `assist` edge (pipeline.mjs: the chat agent, Independent, helping the user at Human task) is no
// step of the work: it says the helper's box sits RIGHT NEXT TO its partner's. So the helper leaves its own layer for
// its partner's (Human task's, in QA's column) when every arrow into it still comes from an earlier layer and every
// arrow out still goes to a later one; else it stays where it was and its assist arrow is drawn like any other. It
// takes its partner's size and sits against it:
//   - left to right, directly ABOVE it, on the corridor side: QA keeps its row level with the middle producer, and
//     the helper's own long arrows (from the Request, to the Output) run in the top corridor, crossing nothing.
//     The gap between the two is ASSIST_GAP high, so the label `assists` fits in it under the helper's subagent pill
//     (pipeline-labels.js keeps labels off the pill: the bottom edge's centre, 11 px down).
//   - top to bottom (a phone), directly RIGHT of it: Human task keeps its place under Agent 1, and the row has room,
//     as three producers share one. The gap there is too narrow for words, so the arrow runs near the row's bottom
//     edge and its label sits just under the gap.
// The arrow is one short straight dashed line across that gap, its head on the partner. A graph with no assist edge
// (no chat agent, or a saved orchestration drawn before it) is laid out exactly as before.
;(() => {
  const ASSIST_GAP = 32 // left to right, between a helper and its partner: the pill's 11 px, then the label's 18
  const ARROW = 7 // an arrow head's length (pipeline-layout.js ARROW)
  const SIDE_IN = 10 // top to bottom, how far inside the row's bottom edge the assists arrow runs
  const MIN_SHARE = 60 // top to bottom, the narrowest a box beside a helper's partner gets (a short name still reads)

  /** Helper id -> partner id, and the helpers moved into their partner's layer in `rank`; see BESIDE above. */
  function moveBeside(nodes, edges, rank) {
    const flowing = edges.filter(e => e.kind !== 'rework' && e.kind !== 'assist')
    const beside = new Map()
    for (const e of edges) {
      if (e.kind !== 'assist' || beside.has(e.from) || beside.has(e.to) || [...beside.values()].includes(e.from)) continue
      const r = rank.get(e.to)
      if (!flowing.every(f => (f.to !== e.from || rank.get(f.from) < r) && (f.from !== e.from || rank.get(f.to) > r))) continue
      rank.set(e.from, r)
      beside.set(e.from, e.to)
    }
    if (beside.size) {
      // a layer the helper left empty closes up, so no column stands empty
      const used = [...new Set(nodes.map(n => rank.get(n.id)))].sort((a, b) => a - b)
      for (const n of nodes) rank.set(n.id, used.indexOf(rank.get(n.id)))
    }
    return beside
  }

  /** id -> the ids in the layer before that send it work, for a box every forward arrow into which is a skip. */
  function anchorsOf(nodes, edges, rank) {
    const out = new Map()
    for (const n of nodes) {
      const ins = edges.filter(e => e.to === n.id && e.kind !== 'rework' && e.kind !== 'assist')
      if (!ins.length || ins.some(e => e.kind !== 'skip')) continue
      const near = ins.filter(e => rank.get(e.from) === rank.get(n.id) - 1).map(e => e.from)
      if (near.length) out.set(n.id, near)
    }
    return out
  }

  /**
   * THE USER'S ROW and BESIDE (see the head): each anchored box moves level with its first sender, each helper against
   * its partner; the other boxes of the layer keep their place alone, else the nearest place that touches nothing,
   * inside the cross span when there is one. Returns the cross span the boxes now need [lo, hi] (wider than before only
   * left to right).
   */
  function alignRows(layers, box, anchors, beside, { c0, crossSpan, gc, lr, crossOf, spanOf }) {
    let lo = c0
    let hi = c0 + crossSpan
    for (const layer of layers) {
      const pinned = layer.filter(n => anchors.has(n.id))
      const helpers = layer.filter(n => layer.some(p => p.id === beside.get(n.id)))
      if (!pinned.length && !helpers.length) continue
      if (!lr && helpers.length) {
        phoneRow(layer, box, anchors, beside, helpers, { c0, crossSpan, gc, crossOf })
        continue
      }
      const placed = []
      for (const n of pinned) {
        const src = anchors.get(n.id).map(id => box.get(id)).sort((a, b) => a.c - b.c)[0]
        const b = box.get(n.id)
        // top to bottom (a phone) the box keeps its own row's width, starting under its sender: three producers share
        // a narrow row, and the user's box must read whole (QA B-4: Huma…, 8 qu…)
        const cs = lr ? src.cs : Math.max(src.cs, crossOf(layer.length))
        const c = lr ? src.c : Math.max(c0, Math.min(src.c, c0 + crossSpan - cs)) // never past the width a phone has
        Object.assign(b, { c, cs, mid: c + cs / 2 })
        placed.push(b)
      }
      // a helper's partner that is not anchored keeps the place it was laid out at; the helper sits against it
      const partners = helpers.map(h => layer.find(p => p.id === beside.get(h.id)))
      for (const p of partners) if (!pinned.includes(p) && !placed.includes(box.get(p.id))) placed.push(box.get(p.id))
      // left to right (top to bottom is phoneRow) the helper sits directly above its partner, its own size
      for (const h of helpers) {
        const p = box.get(beside.get(h.id))
        const c = p.c - ASSIST_GAP - p.cs
        placed.push(Object.assign(box.get(h.id), { c, cs: p.cs, mid: c + p.cs / 2 }))
      }
      let fits = true
      const rest = layer.filter(n => !pinned.includes(n) && !helpers.includes(n) && !partners.includes(n))
      const cs = crossOf(layer.length)
      const start = c0 + (crossSpan - (rest.length * cs + Math.max(0, rest.length - 1) * gc)) / 2
      const clash = c => placed.some(p => c < p.c + p.cs + gc && p.c < c + cs + gc)
      const inside = c => c >= c0 - 0.01 && c + cs <= c0 + crossSpan + 0.01
      const spots = rest.map((n, i) => {
        const want = start + i * (cs + gc)
        const tries = [want, ...placed.flatMap(p => [p.c + p.cs + gc, p.c - gc - cs])]
        const ok = tries.filter(c => !clash(c)).sort((a, b) => (inside(b) - inside(a)) || Math.abs(a - want) - Math.abs(b - want) || b - a)
        const c = ok[0] ?? want
        if (!inside(c)) fits = lr
        placed.push({ c, cs })
        return c
      })
      if (!fits) {
        // top to bottom the width is fixed: lay the layer out as before, the user's box first
        const all = [...pinned, ...rest]
        const k = all.length
        const w = crossOf(k)
        const s0 = c0 + (crossSpan - spanOf(k)) / 2
        all.forEach((n, i) => Object.assign(box.get(n.id), { c: s0 + i * (w + gc), cs: w, mid: s0 + i * (w + gc) + w / 2 }))
        continue
      }
      rest.forEach((n, i) => Object.assign(box.get(n.id), { c: spots[i], cs, mid: spots[i] + cs / 2 }))
      for (const n of layer) {
        const b = box.get(n.id)
        lo = Math.min(lo, b.c)
        hi = Math.max(hi, b.c + b.cs)
      }
    }
    return [lo, hi]
  }

  /**
   * Top to bottom (a phone), a row with a helper in it (Human task | Independent | QA): the width is fixed, so the row is
   * laid out in one go, the partner first, its helper right after it, then the rest. The partner keeps the width its row
   * would give it without the helper (QA B-4: the user's box must read whole), but never so much that a box after it
   * gets under MIN_SHARE; those share what is left, no wider than the partner's row would make them. It all starts
   * under the partner's sender (Human task under Agent 1), moved left only as far as the width needs.
   */
  function phoneRow(layer, box, anchors, beside, helpers, { c0, crossSpan, gc, crossOf }) {
    const k = layer.length
    const partnerOf = h => layer.find(p => p.id === beside.get(h.id))
    const leads = [...new Set(helpers.map(partnerOf))]
    const order = [...leads.flatMap(p => [p, ...helpers.filter(h => partnerOf(h) === p)]), ...layer.filter(n => !leads.includes(n) && !helpers.includes(n))]
    const first = leads[0]
    const src = anchors.has(first.id) ? anchors.get(first.id).map(id => box.get(id)).sort((a, b) => a.c - b.c)[0] : box.get(first.id)
    const others = k - leads.length
    const roomy = crossOf(k - helpers.length) // what the row gives each box without the helpers
    // the room: the whole row, or from under the sender to its end when that is the row bar a rounding (three producers)
    const avail = c0 + crossSpan - Math.max(c0, src.c)
    const room = avail >= crossSpan - 1 ? avail : crossSpan
    const wLead = Math.max(crossOf(k), Math.floor(Math.min(roomy, (room - (k - 1) * gc - others * MIN_SHARE) / leads.length)))
    const share = others ? Math.floor(Math.min(roomy, (crossSpan - leads.length * wLead - (k - 1) * gc) / others)) : 0
    const width = n => (leads.includes(n) ? wLead : share)
    const total = order.reduce((s, n) => s + width(n), 0) + (k - 1) * gc
    let c = Math.max(c0, Math.min(src.c, c0 + crossSpan - total))
    for (const n of order) {
      const cs = width(n)
      Object.assign(box.get(n.id), { c, cs, mid: c + cs / 2 })
      c += cs + gc
    }
  }

  /**
   * The dashed `assists` arrow from a helper's box `a` to its partner's `p` (both { m, c, cs } in one layer): straight
   * across the gap between them, its head on the partner, and its label in the clear by it (pipeline-labels.js may
   * still move it). `text` is the edge's label, `pt(m, c)` writes a point, `main` is a layer's depth along the main
   * axis, `r1` rounds.
   */
  function sideArrow(a, p, text, { lr, main, pt, r1 }) {
    const way = a.c < p.c ? 1 : -1
    const c1 = way > 0 ? a.c + a.cs : a.c // where it leaves the helper
    const c2 = way > 0 ? p.c : p.c + p.cs // its tip, on the partner
    // left to right through the middle of the column; top to bottom near the row's bottom edge (its label goes under)
    const m = lr ? a.m + main / 2 : a.m + main - SIDE_IN
    const b = c2 - way * ARROW
    const head = `M${pt(m, c2)} L${pt(m - 4, b)} L${pt(m + 4, b)} Z`
    const label = lr
      ? { text, x: r1(m + 6), y: r1(Math.max(c1, c2) - 9), rotate: 0, anchor: 'start' } // under the pill, over the partner
      : { text, x: r1((c1 + c2) / 2), y: r1(a.m + main + 12), rotate: 0, anchor: 'middle' } // just under the gap
    return { d: `M${pt(m, c1)} L${pt(m, b)}`, head, label }
  }

  window.PipelineRows = { moveBeside, anchorsOf, alignRows, sideArrow, ASSIST_GAP }
})()
