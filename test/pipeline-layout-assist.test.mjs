// Tests for the chat agent box (Independent) on the Agents diagram (public/pipeline-layout.js): it sits right next to
// the Human task box, in its column (row on a phone), with a dashed `assists` arrow to it, as it helps with the work
// the user does by hand. Left to right it sits directly ABOVE Human task (the corridor side, so QA keeps its row level
// with the middle producer); top to bottom (a phone) directly RIGHT of it (Human task keeps its place under Agent 1).
// Its other two arrows stay: the Request hands it questions, and its work ends at the Output. A graph with no chat
// agent, or no Human task box, lays out as it did. The graphs come from the real pipeline.mjs; the browser files run
// in a vm.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

import { DEFAULT_PIPELINE, pipelineGraph } from '../pipeline.mjs'
import { labelBox, pathPoints, strayLabels, touchedLabels } from './diagram-geometry.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const window = {}
for (const f of ['pipeline-labels.js', 'pipeline-rows.js', 'pipeline-layout.js']) vm.runInNewContext(fs.readFileSync(path.join(HERE, '..', 'public', f), 'utf8'), { window })
const L = window.PipelineLayout
const plain = v => JSON.parse(JSON.stringify(v))

const agents = n => Object.fromEntries(Array.from({ length: n }, (_, i) => [`Agent ${i + 1}`, `Agent ${i + 1}`]))
const chat = { factory: { chat: { name: 'Independent' } } }
const shape = (n, more = {}) => pipelineGraph({ coordinatorLabel: 'Master', codingAgents: { Master: 'Master', ...agents(n), ...(more.codingAgents || {}) }, pipeline: { ...DEFAULT_PIPELINE, ...(more.pipeline || {}) }, ...chat })
/** The live shape (planner, Security, Senior), three producers, one, and none: each with the chat agent. */
const LIVE = shape(3, { codingAgents: { Planner: 'Planner', Security: 'Security', Senior: 'Senior' }, pipeline: { planner: 'Planner', security: 'Security', senior: 'Senior' } })
const SHAPES = [['the live shape', LIVE], ['three producers', shape(3)], ['one producer', shape(1)], ['no producers', shape(0)]]
/** The diagram's box at 1440, 1024 and 390 wide (the page's gutters taken off), and a wider screen. */
const WIDTHS = [1600, 1440 - 120, 1024 - 120, 390 - 32]
const at = lay => new Map(lay.nodes.map(n => [n.id, n]))
const assistOf = g => g.edges.findIndex(e => e.kind === 'assist')

test('ranks: the chat agent shares the Human task box layer (QA column), not the coordinator one', () => {
  for (const [name, g] of SHAPES) {
    const r = L.ranks(g)
    assert.equal(r.independent, r.human, name)
    assert.notEqual(r.independent, r.master, name)
  }
  // the other layers are as they were: Request | Master | the producers | QA and Human task | Push | Output
  assert.deepEqual(plain(L.ranks(shape(3))), { request: 0, master: 1, 'agent-1': 2, 'agent-2': 2, 'agent-3': 2, independent: 3, qa: 3, human: 3, push: 4, outcome: 5 })
})

for (const [name, g] of SHAPES) {
  test(`${name}: Independent sits right next to Human task, above it left to right and right of it top to bottom`, () => {
    for (const width of WIDTHS) {
      for (const rows of [0, 1, 3]) {
        const lay = L.layout(g, { width, rows })
        const b = at(lay)
        const [ind, hum] = [b.get('independent'), b.get('human')]
        const where = `${width}, ${lay.dir}, ${rows} chip rows`
        if (lay.dir === 'LR') {
          assert.equal(ind.x, hum.x, `${where}: one column`)
          assert.equal(ind.w, hum.w, where)
          const gap = hum.y - (ind.y + ind.h)
          assert.ok(gap > 0 && gap <= 40, `${where}: directly above, ${gap} px apart`)
        } else {
          assert.equal(ind.y, hum.y, `${where}: one row`)
          assert.equal(ind.h, hum.h, where)
          const gap = ind.x - (hum.x + hum.w)
          assert.ok(gap > 0 && gap <= 40, `${where}: directly right of it, ${gap} px apart`)
        }
        // nothing between the two
        for (const n of lay.nodes) {
          if (n.id === 'independent' || n.id === 'human') continue
          const between = lay.dir === 'LR'
            ? n.x < hum.x + hum.w && hum.x < n.x + n.w && n.y >= ind.y + ind.h && n.y + n.h <= hum.y
            : n.y < hum.y + hum.h && hum.y < n.y + n.h && n.x >= hum.x + hum.w && n.x + n.w <= ind.x
          assert.ok(!between, `${where}: ${n.id} sits between them`)
        }
      }
    }
  })
}

test('Human task keeps its place: level with Agent 1, QA level with the middle producer left to right; under Agent 1 on a phone', () => {
  for (const width of [1600, 1320]) {
    const b = at(L.layout(LIVE, { width, rows: 2 }))
    assert.equal(b.get('human').y, b.get('agent-1').y)
    assert.equal(b.get('senior').y, b.get('agent-1').y)
    assert.equal(b.get('qa').y, b.get('agent-2').y)
    assert.equal(b.get('security').y, b.get('agent-2').y)
  }
  const phone = at(L.layout(LIVE, { width: 358, rows: 2 }))
  assert.equal(phone.get('human').x, phone.get('agent-1').x)
})

test('the dashed assists arrow runs from Independent to Human task, across the gap between them, its head on Human task', () => {
  for (const [name, g] of SHAPES) {
    for (const width of WIDTHS) {
      const lay = L.layout(g, { width, rows: 1 })
      const b = at(lay)
      const [ind, hum] = [b.get('independent'), b.get('human')]
      const e = lay.edges.find(x => x.i === assistOf(g))
      assert.ok(e, `${name} ${width}: drawn`)
      assert.equal(e.kind, 'assist')
      assert.equal(e.label, 'assists')
      const pts = pathPoints(e.d)
      const [x0, y0] = pts[0]
      const tip = pathPoints(e.head)[0]
      const where = `${name} ${width} ${lay.dir}`
      if (lay.dir === 'LR') {
        assert.ok(Math.abs(y0 - (ind.y + ind.h)) <= 1 && x0 > ind.x && x0 < ind.x + ind.w, `${where}: leaves the bottom of Independent at ${x0},${y0}`)
        assert.ok(Math.abs(tip[1] - hum.y) <= 1 && tip[0] > hum.x && tip[0] < hum.x + hum.w, `${where}: its head on the top of Human task at ${tip}`)
      } else {
        assert.ok(Math.abs(x0 - ind.x) <= 1 && y0 > ind.y && y0 < ind.y + ind.h, `${where}: leaves the left of Independent at ${x0},${y0}`)
        assert.ok(Math.abs(tip[0] - (hum.x + hum.w)) <= 1 && tip[1] > hum.y && tip[1] < hum.y + hum.h, `${where}: its head on the right of Human task at ${tip}`)
      }
      const labels = lay.labels.filter(l => l.text === 'assists')
      assert.equal(labels.length, 1, where)
      assert.deepEqual(plain(labels[0].edges), [assistOf(g)], where)
    }
  }
})

test('the Request still hands Independent its questions, and its work still ends at the Output', () => {
  for (const [name, g] of SHAPES) {
    for (const width of WIDTHS) {
      const lay = L.layout(g, { width, rows: 1 })
      const b = at(lay)
      const near = ([x, y], n) => x >= n.x - 1 && x <= n.x + n.w + 1 && y >= n.y - 1 && y <= n.y + n.h + 1
      for (const [from, to] of [['request', 'independent'], ['independent', 'outcome']]) {
        const e = lay.edges.find(x => x.from === from && x.to === to)
        assert.ok(e, `${name} ${width}: ${from} -> ${to}`)
        assert.ok(near(pathPoints(e.d)[0], b.get(from)), `${name} ${width}: ${from} -> ${to} leaves ${from}`)
        assert.ok(near(pathPoints(e.head)[0], b.get(to)), `${name} ${width}: ${from} -> ${to} ends on ${to}`)
      }
    }
  }
})

test('with no chat agent, or no Human task box, nothing moves: no assist arrow, and the chat agent stays by the coordinator', () => {
  const none = pipelineGraph({ coordinatorLabel: 'Master', codingAgents: { Master: 'Master', ...agents(3) }, pipeline: { ...DEFAULT_PIPELINE } })
  for (const width of WIDTHS) assert.ok(!L.layout(none, { width }).edges.some(e => e.kind === 'assist'))
  // a saved orchestration with no Human task box (or one drawn before the assist arrow): the chat agent where it was
  const g = shape(3)
  const noHuman = { nodes: g.nodes.filter(n => n.id !== 'human'), edges: g.edges.filter(e => e.from !== 'human' && e.to !== 'human') }
  const noAssist = { nodes: g.nodes, edges: g.edges.filter(e => e.kind !== 'assist') }
  for (const graph of [noHuman, noAssist]) {
    const r = L.ranks(graph)
    assert.equal(r.independent, r.master)
    for (const width of WIDTHS) {
      const lay = L.layout(graph, { width, rows: 1 })
      const b = at(lay)
      assert.equal(lay.dir === 'LR' ? b.get('independent').x : b.get('independent').y, lay.dir === 'LR' ? b.get('master').x : b.get('master').y, `${width}: beside the coordinator`)
      assert.ok(!lay.labels.some(l => l.text === 'assists'))
    }
  }
})

for (const [name, g] of SHAPES) {
  for (const width of WIDTHS) {
    test(`geometry with Independent by Human task: ${name} at ${width}: no box on a box, no arrow through a box, labels clear and by their arrows`, () => {
      for (const rows of [0, 1, 3]) {
        const lay = L.layout(g, { width, rows })
        const where = `${name}, ${width}, ${lay.dir}, ${rows} chip rows`
        assert.ok(lay.width <= width, `${where}: ${lay.width} wide`)
        const boxes = lay.nodes
        for (const [i, a] of boxes.entries()) {
          for (const b of boxes.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${where}: ${a.id} on ${b.id}`)
        }
        for (const e of lay.edges) {
          for (const [x, y] of pathPoints(e.d)) {
            const hit = boxes.find(b => x > b.x + 1 && x < b.x + b.w - 1 && y > b.y + 1 && y < b.y + b.h - 1)
            assert.ok(!hit, `${where}: ${e.from} -> ${e.to} runs through ${hit?.id}`)
          }
        }
        assert.deepEqual(touchedLabels(lay), [], where)
        const texts = lay.labels.map(l => labelBox(l, 0))
        for (const [i, t] of texts.entries()) {
          for (const n of boxes) assert.ok(!(t[0] < n.x + n.w && n.x < t[2] && t[1] < n.y + n.h && n.y < t[3]), `${where}: ${lay.labels[i].text} on ${n.id}`)
          for (const u of texts.slice(i + 1)) assert.ok(!(t[0] < u[2] && u[0] < t[2] && t[1] < u[3] && u[1] < t[3]), `${where}: two labels overlap`)
          assert.ok(t[0] >= 0 && t[1] >= 0 && t[2] <= lay.width && t[3] <= lay.height, `${where}: ${lay.labels[i].text} outside the drawing`)
        }
        // the assists label is by its own arrow (the known exception of pipeline-layout-senior.test.mjs aside)
        assert.deepEqual(strayLabels(lay).filter(s => s.text === 'assists'), [], where)
      }
    })
  }
}

test('the page loads pipeline-rows.js after the labels and before the layout, and npm run check covers it', () => {
  const html = fs.readFileSync(path.join(HERE, '..', 'public', 'index.html'), 'utf8')
  const at = f => html.indexOf(`<script src="${f}"></script>`)
  assert.ok(at('pipeline-labels.js') >= 0 && at('pipeline-labels.js') < at('pipeline-rows.js') && at('pipeline-rows.js') < at('pipeline-layout.js'))
  const check = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'package.json'), 'utf8')).checkList
  assert.ok(check.includes('node --check public/pipeline-rows.js'))
})
