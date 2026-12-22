# Solo Walkthroughs, Part 2 (watcher and pages): Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Switch solo walkthroughs on: a timer in the server writes a flow for each task a solo session works on, the Flows page shows those flows (a filter, a Solo column, a Live tab), and a solo session's card on Home links to its walkthrough.

**Architecture:** `solo-watch.mjs` is the thin wiring around Part 1's pure `advance`: every 20 seconds it gathers the solo sessions and their cached transcript events (async), then reads the stored solo flows, runs `advance` and writes what changed in ONE synchronous block, so a press on Archive or Delete can never land in the middle of a pass. `/api/flows` serves solo flows only when asked (`?solo=any`) and never gives one a route, so the board groups them by status with no extra rule. The browser side is two new pure modules, `flow-solo.js` (the board's parts) and `flow-live.js` (the opened flow's parts), with one-line hooks in `flows.js`.

**Tech Stack:** Node 20+ ESM, no dependencies, `node --test`. Browser files are plain IIFE scripts that set one `window.X`, tested by running the file text in `node:vm`.

**Spec:** `docs/superpowers/specs/2026-12-18-solo-walkthrough-design.md` (sections 4, 5, 7 and 8; slices 4 and 5 of the build order, which ship together).

**Part 1 (merged, PR 21):** `docs/superpowers/plans/2026-12-18-solo-walkthrough-part-1-store-and-rules.md`. Its last section, "What Part 2 picks up", is the hand-off this plan answers; the answers are in "Decisions this plan makes" below.

## Global Constraints

- Only the dashboard's watcher writes a solo flow. The user may archive, restore and delete one through the page's existing routes. Nothing else changes one: no status select, no Drop, no answer, no verify.
- `listFlows` skips solo flows by default. Only `solo-watch.mjs`, `factory-routes.mjs` and `trash-routes.mjs` may pass `solo` (the guard test in `test/flows-solo.test.mjs`). `solo-watch.mjs` must NOT call `listFlowIds(` (a second guard list).
- No model call anywhere in this feature. That includes the page: an opened solo flow never asks the server to learn words, score quality or predict cost.
- A solo flow stores step titles, times, file paths and the agent's own one-line updates. It never stores command output or file contents.
- The timer runs every 20 seconds and skips a pass while the last one still runs. A flow file is written only when its content changed.
- A flow the user deleted is not written again while it waits in the flow archive. A flow the user archived stays archived.
- An ordinary flow that already sits at a `solo-` id is never written over.
- The live words are `working | quiet | waiting | idle`, the same rule as `public/pipeline-live.js` (quiet after 5 minutes with no transcript write).
- Every new source file goes on `checkList` in `package.json`, or `node tools/check.mjs` does not cover it. Put it right BEFORE the last entry, as `node --check <file> && `: the list must keep ending with `node --check public/glow.js` (`test/glow.test.mjs` pins that).
- Most files in the working tree use CRLF line endings; `solo-flow.mjs`, `test/solo-flow.test.mjs` and everything under `docs/` use LF. Keep a file's existing line endings when editing it. New files: match the neighbours (CRLF for `.mjs`, `.js`, `.css` in the root, `public/` and `test/`).
- Both themes: every new colour comes from an existing token in `public/styles.css` (`--ok`, `--warn`, `--line`, `--surface-2`, `--ink`, `--ink-2`, `--muted`). No hex colour in new CSS.
- Commits: the repo's git user is the sole author. No co-author line and no tool attribution. No double quote and no apostrophe in a commit message. Subjects are plain sentences, no prefix (see `git log`). Subagents do not commit: they leave the work in the tree and the main session commits it.
- The worktree needs the git-ignored `config.json`: it is already copied into `.worktrees/solo-walkthrough-part-2`. Without it most test files fail with `config.json is missing`.
- Run one test file with `node --test test/<file>.test.mjs`, the whole suite with `node --test test/*.test.mjs` (about a minute), the syntax check with `node tools/check.mjs`. `test/subagent-routes.test.mjs` has one wall-clock test that fails now and then and passes alone: rerun it alone before treating it as a break.

## Decisions this plan makes

Each answers a line of Part 1's hand-off or a gap the code map found. They are the plan's own calls, open to the user's correction.

1. **The dashboard's own runs.** The registry on this machine showed only interactive entries, so how a `claude -p` run registers could not be observed. A session is marked `own` when its id is the Ask drawer chat's (`chatStatus().sessionId`, the only dashboard run that keeps a transcript in the repo) or its registry `entrypoint` is `sdk-cli` (what headless transcript lines carry). So any headless run gets no walkthrough, whoever started it: a walkthrough is for a session someone sits in. The other dashboard runs use `--no-session-persistence` and leave no transcript to read.
2. **Read points live in their own file.** A session's read point was the newest `readTo` on any stored flow, so deleting that flow rewound it. The watcher now keeps each session's read point in `data/solo-read.json` and hands it to `advance` (`readPoints`). This covers a deleted flow AND one deleted for good, across a restart. Cost: work a session does on a task while its walkthrough waits in the archive is not in the walkthrough if it is later restored.
3. **Untitled work after a delete starts a new walkthrough.** A ticket's walkthrough has one id, so it stays away while it waits in the archive. An untitled one is named by its start time, so new untitled work in that session gets a new id and a new walkthrough.
4. **Landed means the walkthrough's own last commit landed.** A branch just cut from dev is already "in dev" to the Flow view's check, which would close a walkthrough every time its session paused. So a task counts as landed only when the newest commit the walkthrough saw is the tip of the task's newest branch and that tip is in a level. Anything else (a squash merge, a deleted branch, an amended commit, no commit at all) falls back to the 30 minute rule.
5. **The git check is asked at most once a minute**, only for open walkthroughs that hold a commit, and one pass later than the commit (the list of open tasks comes from the pass before).
6. **The cost of a pass is not capped by age.** Reading the flow files (`listFlows`) is the cost, and one open Flows page already asks for the same read every 15 seconds. Leaving old flows out of `advance` would save the cheap half and risk writing a new flow over an old one. The pass time is on the watchdog's heartbeat (`beat('solo', ms)`), where a slow pass shows.
7. **The two limits of reading once are not joined** (one task in an untitled flow and its ticket flow; untitled work filed under the next ticket on the first pass after a start). The fix is in the keying the Flow view shares, as the spec says.
8. **A solo flow never gets a route** from `/api/flows`. The server infers a route for every flow, which would keep a finished walkthrough on the board as still on its way.
9. **The page locks an opened solo flow down to Archive and Delete**, and the server refuses every other write to one with 409. The watcher would overwrite such a change within 20 seconds anyway.
10. **The Output tab of a solo flow shows its story only.** The usual blocks (How to test, Cost, Send as a pull request, Completed) belong to an orchestrated flow and some start paid work.
11. **A solo flow opens on Live.** The one exception is a link to one of its steps, which opens Status at that step, as on any flow. Live is never the remembered tab; choosing another tab on a solo flow is remembered as usual for other flows.
12. **`public/flows.js` grows by about 15 lines** (it is already over the 600 line mark). Everything else is in the two new modules.

## File Structure

| File | Responsibility |
| --- | --- |
| `solo-flow.mjs` (modify) | `advance` takes `readPoints`: a session's read point no longer depends on a flow still being there |
| `flow-keys.mjs` (modify) | `treeKeys(worktrees)`: the worktree and ticket lookups, moved out of `flow.mjs` |
| `flow.mjs` (modify) | uses `treeKeys`; behaviour unchanged |
| `solo-watch.mjs` (create) | the wiring: live word, read point file, landed check, one pass, the timer |
| `factory-routes.mjs` (modify) | `?solo=` on the list, no route for a solo flow, 409 for any other write to one |
| `trash-routes.mjs` (modify) | archived solo flows in the archive list; no stop line to an agent for a deleted solo flow |
| `server.mjs` (modify) | builds the watcher, starts it, adds `walkthrough` to each status record |
| `heal-beats.mjs` (modify) | the header comment lists the new loop |
| `public/flow-solo.js` (create) | the board's solo parts: the filter, the card, the tile, the Solo column |
| `public/flow-live.js` (create) | the opened solo flow's parts: the Live timeline and the story |
| `public/flow-solo.css` (create) | the styles of both |
| `public/flow-tabs.js` (modify) | the solo tab list (Live, Output, Status, Process) |
| `public/flow-head.js` (modify) | no status select and no Drop in a solo flow's menu |
| `public/flows.js` (modify) | the hooks: ask for solo flows, the filter, the column, the Live panel, the locks |
| `public/flows-page.js` (modify) | the head count follows the filter |
| `public/agent-cards.js`, `public/agent-cards.css` (modify) | the Walkthrough link |
| `public/index.html`, `package.json`, `README.md` (modify) | the new files loaded, checked and described |
| `test/solo-flow.test.mjs`, `test/flow-keys.test.mjs` (modify) | the read points; `treeKeys` |
| `test/solo-watch.test.mjs`, `test/solo-routes.test.mjs`, `test/solo-wiring.test.mjs`, `test/flow-solo-ui.test.mjs` (create) | the watcher; the routes; the server wiring; the page |
| `test/agent-cards.test.mjs` (modify) | the Walkthrough link |
| `test/copy.test.mjs` (modify) | one pattern follows `buildOpened(f)` |

---

### Task 1: A session's read point survives its flow

`advance` works out how far a session was read from the stored flows. When the flow that holds the newest read point is deleted, the session is read again from further back. This task lets the caller pass the read points it kept.

**Files:**
- Modify: `solo-flow.mjs` (the header comment line 13, `advanceSession` lines 242-262, `advance` lines 309-315)
- Test: `test/solo-flow.test.mjs` (append at the end)

**Interfaces:**
- Consumes: nothing new.
- Produces: `advance({ sessions, stored, trashed = new Set(), readPoints = new Map(), now, ctx })`. `readPoints` is a `Map` of session id to an ISO time. `trashed` needs only a `has(id)` method. Everything else is unchanged.

- [ ] **Step 1: Write the failing tests**

Append to `test/solo-flow.test.mjs` (the helpers `pass`, `session`, `ev`, `at` and `byId` are already in the file):

```js
test('a read point kept for a session whose flow is gone is not read past again', () => {
  const events = [ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js'), ev.say(3403, 'Fixed the check.')]
  // the flow these made was deleted for good: nothing is stored, but the watcher kept how far the session was read
  const kept = new Map([['d75abf38-b193', at(3403)]])
  assert.deepEqual(pass([session(events)], [], { readPoints: kept }), [])
  const out = pass([session([...events, ev.edit(3410, 'b.js')])], [], { readPoints: kept })
  assert.equal(out.length, 1)
  assert.deepEqual(out[0].nodes.map(n => n.title), ['Edited 1 file'])
})

test('untitled work read before a kept read point does not stop the session: later work still gets its flow', () => {
  const events = [ev.user(3400, 'tidy up'), ev.edit(3402, 'a.js'), ev.user(3410, 'and the other file'), ev.edit(3412, 'b.js')]
  const out = pass([session(events)], [], { readPoints: new Map([['d75abf38-b193', at(3402)]]) })
  assert.equal(out.length, 1)
  assert.match(out[0].id, /^solo-ask-d75abf38-/)
  assert.deepEqual(out[0].nodes.map(n => n.title), ['You asked: and the other file', 'Edited 1 file'])
})

test('untitled work after a deleted flow starts a new walkthrough, not the older untitled one', () => {
  const first = pass([session([ev.user(3290, 'tidy up'), ev.edit(3300, 'a.js')])])
  assert.equal(first.length, 1)
  // a later flow of this session (read to 3350) was deleted: the stored untitled flow is no longer the one it was last on
  const events = [ev.user(3290, 'tidy up'), ev.edit(3300, 'a.js'), ev.user(3400, 'one more thing'), ev.edit(3402, 'b.js')]
  const out = pass([session(events)], first, { readPoints: new Map([['d75abf38-b193', at(3350)]]) })
  const fresh = out.find(f => f.id !== first[0].id)
  assert.ok(fresh, 'a new flow')
  assert.match(fresh.id, /^solo-ask-d75abf38-/)
  assert.deepEqual(fresh.nodes.map(n => n.title), ['You asked: one more thing', 'Edited 1 file'])
  assert.equal((byId(out, first[0].id) || first[0]).nodes.length, first[0].nodes.length)
})
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `node --test test/solo-flow.test.mjs`
Expected: the three new tests FAIL. The first returns a flow on its first assert (the read point is ignored), the second returns ONE flow holding all four steps instead of only the last two (the read point is ignored, so everything is read again), the third finds no new flow (the new steps went into the old one).

- [ ] **Step 3: Implement**

In `solo-flow.mjs`, change the header comment line

```js
//   advance({ sessions, stored, trashed, now, ctx })   one pass: the flows to write
```

to

```js
//   advance({ sessions, stored, trashed, readPoints, now, ctx })   one pass: the flows to write
```

In `advanceSession`, change the signature and the lines that work out the read point. Replace

```js
function advanceSession(session, flows, { trashed, now, ctx }) {
  const events = session.events.filter(e => e?.t)
  resolveBackgroundTests(events)
  const keys = keyEvents(events, ctx)
  const hold = holdAt(events, now)
  const read = lastRead(flows, session.sessionId)
  const readTo = read ? ms(read.at) : -Infinity
  // untitled work continues the flow this session was last on when that one is untitled too, until a ticket comes between
  let ask = read?.flow.solo.task === 'none' ? read.flow.id : null
```

with

```js
function advanceSession(session, flows, { trashed, readPoints, now, ctx }) {
  const events = session.events.filter(e => e?.t)
  resolveBackgroundTests(events)
  const keys = keyEvents(events, ctx)
  const hold = holdAt(events, now)
  const read = lastRead(flows, session.sessionId)
  // The read point is the newest of: a stored flow's, and the one the caller kept (solo-watch.mjs). A flow the user
  // deleted takes its `readTo` with it, and without the kept one its events would be read again into another flow.
  const kept = ms(readPoints.get(session.sessionId))
  const readTo = Math.max(read ? ms(read.at) : -Infinity, Number.isNaN(kept) ? -Infinity : kept)
  // the stored flow this session was last on: none when the flow that holds the read point is gone
  const last = read && ms(read.at) >= readTo ? read.flow : null
  // untitled work continues the flow this session was last on when that one is untitled too, until a ticket comes between
  let ask = last?.solo.task === 'none' ? last.id : null
```

A few lines down, replace

```js
        current = read.flow.solo.task === 'none' ? read.flow.id : null
```

with

```js
        current = last?.solo.task === 'none' ? last.id : null
```

In `advance`, replace

```js
export function advance({ sessions, stored, trashed = new Set(), now, ctx }) {
```

with

```js
/**
 * One pass. `stored`: the solo flows on disk, without the `derived` field listFlows adds. `trashed`: anything with
 * `has(id)`, true for a flow that waits in the archive (it is not made again). `readPoints`: session id -> the
 * newest time that session was ever read to, kept by the caller so it outlives a deleted flow. Returns only the
 * flows that changed.
 */
export function advance({ sessions, stored, trashed = new Set(), readPoints = new Map(), now, ctx }) {
```

and in its loop replace

```js
      const id = advanceSession(s, flows, { trashed, now, ctx })
```

with

```js
      const id = advanceSession(s, flows, { trashed, readPoints, now, ctx })
```

- [ ] **Step 4: Run the tests and see them pass**

Run: `node --test test/solo-flow.test.mjs`
Expected: every test passes (51 in all: the 48 from Part 1 and these 3).

- [ ] **Step 5: Commit**

```bash
git add solo-flow.mjs test/solo-flow.test.mjs
git commit -m "Let a solo session read point outlive the flow that held it"
```

---

### Task 2: The worktree and ticket lookups move to the shared keying module

`keyEvents` asks its context two things: which tickets a worktree folder stands for, and which task a ticket id belongs to. The Flow view builds both inline in `flow.mjs`. The watcher needs the same answers, so they move to `flow-keys.mjs`. A pure move: the Flow view's behaviour does not change.

**Files:**
- Modify: `flow-keys.mjs` (imports at lines 10-12; add `treeKeys` after `keyEvents`)
- Modify: `flow.mjs` (lines 84-93 and 104-109)
- Test: `test/flow-keys.test.mjs` (append)

**Interfaces:**
- Consumes: `idsInBranch(branch)` from `transcripts.mjs` (returns the ticket ids in a branch or folder name, upper case, `[]` for none or for `undefined`).
- Produces: `treeKeys(worktrees)` returning `{ keyOfId(id), idsOfTree(name) }`. `worktrees` is `[{ path, branch }]`.

- [ ] **Step 1: Write the failing tests**

Append to `test/flow-keys.test.mjs`:

```js
test('a worktree stands for the tickets its branch names, else the ones its folder names', () => {
  const k = K.treeKeys([{ path: 'C:/repo/.worktrees/login', branch: 'fix/flin-7-login' }, { path: 'C:/repo/.worktrees/flin-9-x', branch: 'chore/tidy' }])
  assert.deepEqual(k.idsOfTree('login'), ['FLIN-7'])
  assert.deepEqual(k.idsOfTree('flin-9-x'), ['FLIN-9'])
  assert.deepEqual(k.idsOfTree('unknown'), [])
})

test('a branch that names two tickets makes them one task, unless one has a branch of its own', () => {
  const both = K.treeKeys([{ path: '/r/a', branch: 'feat/flin-1-flin-2' }])
  assert.equal(both.keyOfId('FLIN-1'), 'FLIN-1+FLIN-2')
  assert.equal(both.keyOfId('FLIN-2'), 'FLIN-1+FLIN-2')
  assert.equal(both.keyOfId('FLIN-3'), 'FLIN-3')
  const own = K.treeKeys([{ path: '/r/a', branch: 'feat/flin-1-flin-2' }, { path: '/r/b', branch: 'fix/flin-1' }])
  assert.equal(own.keyOfId('FLIN-1'), 'FLIN-1')
  assert.equal(own.keyOfId('FLIN-2'), 'FLIN-1+FLIN-2')
})

test('no worktrees is no lookups, not an error', () => {
  const k = K.treeKeys([])
  assert.equal(k.keyOfId('FLIN-1'), 'FLIN-1')
  assert.deepEqual(k.idsOfTree('flin-4-tree'), ['FLIN-4'])
})
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `node --test test/flow-keys.test.mjs`
Expected: the three new tests FAIL with `K.treeKeys is not a function`.

- [ ] **Step 3: Move the code**

In `flow-keys.mjs`, replace the import lines

```js
import { OUTCOME } from './flow-nodes.mjs'
import { testOutcome } from './report.mjs'
import { idsInText } from './transcripts.mjs'
```

with

```js
import path from 'node:path'

import { OUTCOME } from './flow-nodes.mjs'
import { testOutcome } from './report.mjs'
import { idsInBranch, idsInText } from './transcripts.mjs'
```

and add at the end of the file:

```js

/**
 * The two lookups keyEvents asks its context for, from the worktree list ([{ path, branch }]): the tickets a
 * worktree folder stands for (its branch's, else its folder name's), and the task a ticket id belongs to. A branch
 * that names several tickets is ONE task (`A+B`), unless one of them also has a branch of its own. The Flow view
 * (flow.mjs) and the solo watcher (solo-watch.mjs) both build their context from this.
 */
export function treeKeys(worktrees) {
  const branchOfTree = new Map(worktrees.map(w => [path.basename(w.path), w.branch]))
  const multi = new Map()
  for (const b of worktrees.map(w => w.branch)) {
    const ids = idsInBranch(b)
    if (ids.length > 1) for (const id of ids) multi.set(id, ids.join('+'))
  }
  for (const b of worktrees.map(w => w.branch)) {
    const ids = idsInBranch(b)
    if (ids.length === 1) multi.delete(ids[0]) // a branch of its own: keep it a task of its own
  }
  return {
    keyOfId: id => multi.get(id) || id,
    idsOfTree: name => {
      const b = branchOfTree.get(name)
      const ids = idsInBranch(b || '')
      return ids.length ? ids : idsInBranch(name)
    },
  }
}
```

In `flow.mjs`, change the import

```js
import { classify, gitSteps, keyEvents, resolveBackgroundTests } from './flow-keys.mjs'
```

to

```js
import { classify, gitSteps, keyEvents, resolveBackgroundTests, treeKeys } from './flow-keys.mjs'
```

Then in `buildFlow` delete these nine lines (keep the `branchOfTree` line above them: line 326 still reads it):

```js
  const multi = new Map()
  for (const b of worktrees.map(w => w.branch)) {
    const ids = idsInBranch(b)
    if (ids.length > 1) for (const id of ids) multi.set(id, ids.join('+'))
  }
  for (const b of worktrees.map(w => w.branch)) {
    const ids = idsInBranch(b)
    if (ids.length === 1) multi.delete(ids[0]) // a branch of its own: keep it a task of its own
  }
```

and in the `ctx` object replace

```js
    keyOfId: id => multi.get(id) || id,
    idsOfTree: name => {
      const b = branchOfTree.get(name)
      const ids = idsInBranch(b || '')
      return ids.length ? ids : idsInBranch(name)
    },
```

with

```js
    ...treeKeys(worktrees), // keyOfId and idsOfTree (flow-keys.mjs)
```

`flow.mjs` still uses `idsInBranch` (line 145) and `path`, so its imports stay.

- [ ] **Step 4: Run the tests and see them pass**

Run: `node --test test/flow-keys.test.mjs`
Expected: all pass. Then run every test file whose name starts with `flow` to prove the move changed nothing: `node --test test/flow*.test.mjs`. Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add flow-keys.mjs flow.mjs test/flow-keys.test.mjs
git commit -m "Move the worktree and ticket lookups into the shared keying module"
```

---

### Task 3: The watcher's small rules: the live word, the read point file, the landed check

Three small pieces the pass in Task 4 is built from, each testable alone.

**Files:**
- Create: `solo-watch.mjs`
- Create: `test/solo-watch.test.mjs`
- Modify: `package.json` (`checkList`)

**Interfaces:**
- Consumes: `writeAtomic(file, text)` from `atomic-write.mjs` (creates the folder); `DATA_DIR` from `flows.mjs`; `SOLO.firstStartMs` from `solo-flow.mjs`.
- Produces, all exported from `solo-watch.mjs`:
  - `QUIET_MS` (300000)
  - `liveWord({ status, working, transcriptAt, waiting }, now)` returning `'working' | 'quiet' | 'waiting' | 'idle'`
  - `READ_FILE` (the default path, `<DATA_DIR>/solo-read.json`)
  - `loadReadPoints(file = READ_FILE)` returning a `Map`
  - `bumpReadPoints(points, flows)` returning `true` when a point moved
  - `pruneReadPoints(points, now)` returning `true` when a point was dropped
  - `saveReadPoints(points, file = READ_FILE)`
  - `lastCommit(flow)` returning a short sha or `''`
  - `hasLanded(fact, sha)` returning a boolean; `fact` is one value of the `Map` `gitFacts` returns (`{ newest: { name, sha, at }, reached: { followup, dev, stage } | null }`)

- [ ] **Step 1: Write the failing tests**

Create `test/solo-watch.test.mjs`:

```js
// Tests for solo-watch.mjs: the wiring of solo walkthroughs. The live word (the same rule as the Agents diagram),
// the file that keeps how far each session was read, the landed check, and one pass of the watcher against a real
// flow store in a temp folder. FACTORY_DATA_DIR points at that folder BEFORE flows.mjs is imported.
// Spec: docs/superpowers/specs/2026-12-18-solo-walkthrough-design.md, section 4.

import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
process.env.FACTORY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'solo-watch-test-'))
const F = await import('../flows.mjs')
const T = await import('../trash.mjs')
const { useTicketPrefixes } = await import('../transcripts.mjs')
const W = await import('../solo-watch.mjs')
useTicketPrefixes(['FLIN'])
after(() => fs.rmSync(F.DATA_DIR, { recursive: true, force: true }))

const T0 = Date.UTC(2026, 11, 22, 1, 0, 0)
const at = sec => new Date(T0 + sec * 1000).toISOString()
const NOW = T0 + 3600_000
const READ = path.join(F.DATA_DIR, 'solo-read.json')

beforeEach(() => {
  fs.rmSync(F.FLOWS_DIR, { recursive: true, force: true })
  fs.rmSync(T.TRASH_DIR, { recursive: true, force: true })
  fs.rmSync(READ, { force: true })
})

// ═══ the live word ═══

test('the live word is waiting first, then working or quiet, else idle', () => {
  const fresh = new Date(NOW - 60_000).toISOString()
  const stale = new Date(NOW - W.QUIET_MS).toISOString()
  assert.equal(W.liveWord({ status: 'busy', working: true, transcriptAt: fresh, waiting: true }, NOW), 'waiting')
  assert.equal(W.liveWord({ status: 'waiting', working: false, transcriptAt: fresh, waiting: false }, NOW), 'waiting')
  assert.equal(W.liveWord({ status: 'busy', working: true, transcriptAt: fresh, waiting: false }, NOW), 'working')
  assert.equal(W.liveWord({ status: 'busy', working: true, transcriptAt: stale, waiting: false }, NOW), 'quiet')
  assert.equal(W.liveWord({ status: 'busy', working: true, transcriptAt: null, waiting: false }, NOW), 'working')
  assert.equal(W.liveWord({ status: 'idle', working: false, transcriptAt: stale, waiting: false }, NOW), 'idle')
})

test('the live word follows the same rule as the Agents diagram, case by case', () => {
  const ctx = vm.createContext({ window: {} })
  vm.runInContext(fs.readFileSync(path.join(HERE, '..', 'public', 'pipeline-live.js'), 'utf8'), ctx)
  const P = ctx.window.PipelineLive
  assert.equal(W.QUIET_MS, P.QUIET_MS)
  for (const waiting of [false, true]) {
    for (const status of ['busy', 'idle', 'waiting']) {
      for (const working of [false, true]) {
        for (const age of [null, 60_000, W.QUIET_MS - 1, W.QUIET_MS, W.QUIET_MS + 60_000]) {
          const transcriptAt = age == null ? null : new Date(NOW - age).toISOString()
          const page = P.state({ waitingOnYou: waiting ? { reason: 'x' } : null, status, state: working ? 'active' : 'idle', transcriptAt }, { now: NOW })
          assert.equal(W.liveWord({ status, working, transcriptAt, waiting }, NOW), page, JSON.stringify({ waiting, status, working, age }))
        }
      }
    }
  }
})

// ═══ the read points ═══

test('a read point only moves forward, to the newest time any flow read that session to', () => {
  const points = new Map([['s-1', at(100)]])
  const flows = [{ solo: { sessions: { 's-1': { readTo: at(50) }, 's-2': { readTo: at(70) } } } }, { solo: { sessions: { 's-2': { readTo: at(90) } } } }]
  assert.equal(W.bumpReadPoints(points, flows), true)
  assert.deepEqual([...points], [['s-1', at(100)], ['s-2', at(90)]])
  assert.equal(W.bumpReadPoints(points, flows), false)
})

test('a read point older than two days is dropped: nothing that old can start a flow', () => {
  const points = new Map([['old', new Date(NOW - 2 * 86_400_000 - 1000).toISOString()], ['new', at(0)]])
  assert.equal(W.pruneReadPoints(points, NOW), true)
  assert.deepEqual([...points.keys()], ['new'])
  assert.equal(W.pruneReadPoints(points, NOW), false)
})

test('read points are saved and read back; a missing or broken file is no points, and a bad entry is left out', () => {
  assert.equal(W.loadReadPoints(READ).size, 0)
  W.saveReadPoints(new Map([['s-1', at(1)]]), READ)
  assert.deepEqual([...W.loadReadPoints(READ)], [['s-1', at(1)]])
  fs.writeFileSync(READ, '{ not json')
  assert.equal(W.loadReadPoints(READ).size, 0)
  fs.writeFileSync(READ, JSON.stringify({ 's-1': 5, 's-2': 'soon', 's-3': at(2) }))
  assert.deepEqual([...W.loadReadPoints(READ)], [['s-3', at(2)]])
})

// ═══ landed ═══

test('the last commit of a walkthrough is the newest one a commit step that went through holds', () => {
  const step = (commits, extra = {}) => ({ id: 'n', type: 'step', title: 'Committed', solo: { kind: 'commit', commits, ...extra } })
  assert.equal(W.lastCommit({ nodes: [step(['aaa1111']), { id: 'e', type: 'step', title: 'Edited 1 file', solo: { kind: 'edit', files: ['a.js'] } }, step(['bbb2222', 'ccc3333'])] }), 'ccc3333')
  assert.equal(W.lastCommit({ nodes: [step(['aaa1111']), step([], { failed: true })] }), 'aaa1111')
  assert.equal(W.lastCommit({ nodes: [] }), '')
})

test('a task has landed when the commit the walkthrough last saw is the tip of a branch that reached a level', () => {
  const fact = (sha, reached) => ({ newest: { name: 'fix/flin-1', sha, at: at(10) }, reached })
  assert.equal(W.hasLanded(fact('abc1234def0', { followup: false, dev: true, stage: false }), 'abc1234'), true)
  assert.equal(W.hasLanded(fact('abc1234def0', { followup: false, dev: false, stage: false }), 'abc1234'), false) // not merged yet
  assert.equal(W.hasLanded(fact('9999999aaa0', { followup: true, dev: true, stage: false }), 'abc1234'), false) // a branch just cut from dev: its tip is not this work
  assert.equal(W.hasLanded(fact('abc1234def0', { followup: false, dev: true, stage: false }), ''), false)
  assert.equal(W.hasLanded(fact('abc1234def0', { followup: false, dev: true, stage: false }), 'abc'), false) // too short to tell one commit from another
  assert.equal(W.hasLanded({ newest: undefined, reached: null }, 'abc1234'), false)
  assert.equal(W.hasLanded(undefined, 'abc1234'), false)
})
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `node --test test/solo-watch.test.mjs`
Expected: FAIL at the import, `Cannot find module ... solo-watch.mjs`.

- [ ] **Step 3: Implement**

Create `solo-watch.mjs`:

```js
// Solo walkthroughs: the wiring. solo-flow.mjs holds the rules (pure: sessions, events and stored flows in, the flows
// to write out); this file reads the sessions and their transcripts, runs one pass every 20 seconds and writes what
// changed. Spec: docs/superpowers/specs/2026-12-18-solo-walkthrough-design.md, section 4.
//
//   liveWord(session facts, now)     what a session is doing, in the store's words (the Agents diagram's rule)
//   loadReadPoints / bumpReadPoints / pruneReadPoints / saveReadPoints
//                                    how far each session was read, in data/solo-read.json: kept apart from the flows
//                                    so deleting a walkthrough never makes its session be read again
//   lastCommit(flow), hasLanded(fact, sha)   the finish rule's git half
//   makeSoloWatch(deps)              { tick, start, walkthroughOf }
//
// ⚠️ This is the ONLY writer of a solo flow. It calls no model. It never reads a transcript the status route does not
// already read (the same cached scan, transcripts.mjs scanTranscript).

import fs from 'node:fs'
import path from 'node:path'

import { writeAtomic } from './atomic-write.mjs'
import { DATA_DIR } from './flows.mjs'
import { SOLO } from './solo-flow.mjs'

// ═══ The live word ═══

export const QUIET_MS = 5 * 60_000 // MUST CHANGE IN LOCKSTEP with public/pipeline-live.js QUIET_MS

/**
 * What a session is doing, in the words the store takes (flows.mjs SOLO_LIVE). The same rule as the Agents diagram
 * (public/pipeline-live.js state): waiting on you first; then working, or quiet once its transcript has been still
 * for five minutes; else idle. `working` is the server's own test (server.mjs describeAgent): the registry says busy,
 * or the transcript was written in the last minute.
 */
export function liveWord({ status, working, transcriptAt, waiting }, now) {
  if (waiting || status === 'waiting') return 'waiting'
  if (!working) return 'idle'
  const t = transcriptAt ? Date.parse(transcriptAt) : NaN
  return !Number.isNaN(t) && now - t >= QUIET_MS ? 'quiet' : 'working'
}

// ═══ The read points ═══

export const READ_FILE = path.join(DATA_DIR, 'solo-read.json')
// A read point this old is dropped. Safe: an event older than SOLO.firstStartMs cannot start a flow, and a flow that
// still exists holds its own `readTo`.
const KEEP_MS = 2 * SOLO.firstStartMs

/** session id -> the newest time that session was read to (ISO). A missing or unreadable file is no points. */
export function loadReadPoints(file = READ_FILE) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    return new Map(Object.entries(raw).filter(([, at]) => typeof at === 'string' && !Number.isNaN(Date.parse(at))))
  } catch {
    return new Map()
  }
}

/** Move each session's point forward to the newest `readTo` any of these flows holds. True when one moved. */
export function bumpReadPoints(points, flows) {
  let moved = false
  for (const f of flows) {
    for (const [id, s] of Object.entries(f.solo?.sessions || {})) {
      const have = Date.parse(points.get(id))
      if (!(Date.parse(s?.readTo) > (Number.isNaN(have) ? -Infinity : have))) continue
      points.set(id, s.readTo)
      moved = true
    }
  }
  return moved
}

/** Drop the points too old to matter (KEEP_MS). True when one went. */
export function pruneReadPoints(points, now) {
  let cut = false
  for (const [id, at] of points) {
    if (now - Date.parse(at) <= KEEP_MS) continue
    points.delete(id)
    cut = true
  }
  return cut
}

export function saveReadPoints(points, file = READ_FILE) {
  writeAtomic(file, JSON.stringify(Object.fromEntries(points), null, 1))
}

// ═══ Landed ═══

const SHA_MIN = 7 // a short sha from git's own commit line

/** The newest commit a walkthrough saw its session make (a short sha), or ''. A commit step that failed made none. */
export const lastCommit = flow => (flow.nodes || []).filter(n => n.solo?.kind === 'commit' && !n.solo.failed).flatMap(n => n.solo.commits || []).at(-1) || ''

/**
 * True when the commit the walkthrough last saw (`sha`) is the tip of the task's newest branch AND that tip is in a
 * level (flow-git.mjs gitFacts: `reached`). ⚠️ The tip must be the walkthrough's OWN commit: a branch just cut from
 * dev is already in dev, and without this a walkthrough would close every time its session paused. Anything else (a
 * squash merge, a deleted branch, an amended commit) is not landed, and the 30 minute rule finishes the flow.
 */
export function hasLanded(fact, sha) {
  const tip = fact?.newest?.sha
  const r = fact?.reached
  return Boolean(sha && sha.length >= SHA_MIN && typeof tip === 'string' && tip.startsWith(sha) && r && (r.followup || r.dev || r.stage))
}
```

In `package.json`, in the `checkList` string, put `node --check solo-watch.mjs && ` right before the last entry, `node --check public/glow.js` (the list must keep ending with that entry: `test/glow.test.mjs` pins it).

- [ ] **Step 4: Run the tests and see them pass**

Run: `node --test test/solo-watch.test.mjs`
Expected: 7 tests pass.
Run: `node tools/check.mjs`
Expected: it ends with the file count, one more than before, and no error.

- [ ] **Step 5: Commit**

```bash
git add solo-watch.mjs test/solo-watch.test.mjs package.json
git commit -m "Add the solo watcher small rules: the live word, the read point file and the landed check"
```

---

### Task 4: One pass of the watcher, and its timer

**Files:**
- Modify: `solo-watch.mjs` (imports; add `makeSoloWatch` at the end)
- Modify: `test/solo-watch.test.mjs` (append)

**Interfaces:**
- Consumes:
  - `advance({ sessions, stored, trashed, readPoints, now, ctx })` from `solo-flow.mjs` (Task 1); `isSolo(session, config)`.
  - `treeKeys(worktrees)` from `flow-keys.mjs` (Task 2).
  - `listFlows({ solo: true, archived: 'any' })`, `readFlow(id)` (null when none, throws on bad JSON), `writeFlow(flow)` (throws when the flow does not validate) from `flows.mjs`.
  - `isTrashed(id)` from `trash.mjs`.
  - `gitFacts(git, tasks, from, worktrees)` from `flow-git.mjs`: `tasks` are `[{ key, ids, firstT }]`, returns `Map(key -> fact)`.
  - `registerLoop(name, { label, everyMs, restart })` and `beat(name, ms)` from `heal-beats.mjs`.
- Produces: `makeSoloWatch(deps)` returning `{ tick, start, walkthroughOf }`.
  - `tick()` resolves `'done'`, `'busy'` (a pass was running) or `'failed'`. It never rejects.
  - `start()` registers the loop, runs a pass now and every `every` ms; returns the interval.
  - `walkthroughOf(sessionId)` returns the id of the flow that session is on now, or `''`.
  - `deps`:
    - `sessions`: `async () => [raw registry records]` (`{ sessionId, name, status, cwd, entrypoint, pinned? }`)
    - `scan`: `async (session, worktrees) => { feed: { events }, mtime } | null`; may throw (`code: 'ENOENT'` means no transcript yet)
    - `waits`: `() => [{ sessionId }]`, called AFTER `sessions()`
    - `worktrees`: `async () => [{ path, branch }]`
    - `tickets`: `() => ({ [id]: { title } })`
    - `git`: the server's read-only git runner, handed to `facts`
    - `facts`: defaults to `gitFacts`; a test passes its own
    - `ownIds`: `() => [session ids of the dashboard's own runs]`
    - `config`: `() => ({ coordinator, codingAgents })`, defaults to the real `CONFIG`
    - `now`, `log`, `every` (20000), `readFile` (defaults to `READ_FILE`)

- [ ] **Step 1: Write the failing tests**

Append to `test/solo-watch.test.mjs`:

```js

// ═══ one pass ═══

const CONFIG = { coordinator: 'Master', codingAgents: { 'Agent 1': 'Agent 1' } }
const ev = {
  user: (sec, text) => ({ kind: 'user', t: at(sec), text }),
  say: (sec, text) => ({ kind: 'text', t: at(sec), text }),
  edit: (sec, file) => ({ kind: 'tool', tool: 'Edit', t: at(sec), doneAt: at(sec), file, edits: [{}] }),
  commit: (sec, sha) => ({ kind: 'tool', tool: 'Bash', t: at(sec), doneAt: at(sec), command: 'git commit -m fix', result: `[fix/flin-1 ${sha}] Fix the check`, isError: false }),
}
const WORK = [ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js'), ev.say(3403, 'Fixed the check.')]
const STILL = new Date(NOW - 10 * 60_000).toISOString() // a transcript nobody wrote to for ten minutes
const rec = (sessionId, extra = {}) => ({ sessionId, name: 'side quest', status: 'busy', cwd: 'c:/repo', entrypoint: 'claude-vscode', ...extra })

/**
 * A watch over these sessions. `feeds` maps a session id to its events (the transcript was written a second ago), to
 * `{ events, mtime }`, or to an Error to throw; a session with no entry has no transcript yet.
 */
function watch({ sessions = [], feeds = {}, ...extra } = {}) {
  const logs = []
  const w = W.makeSoloWatch({
    sessions: typeof sessions === 'function' ? sessions : async () => sessions,
    scan: async s => {
      const f = feeds[s.sessionId]
      if (f instanceof Error) throw f
      if (!f) return null
      return Array.isArray(f) ? { feed: { events: f }, mtime: new Date(NOW - 1000).toISOString() } : { feed: { events: f.events }, mtime: f.mtime }
    },
    config: () => CONFIG,
    now: () => NOW,
    log: line => logs.push(line),
    readFile: READ,
    facts: async () => new Map(),
    git: async () => ({ ok: false, out: '', err: '' }),
    ...extra,
  })
  return { ...w, logs }
}
const solo = () => F.listFlows({ solo: true, archived: 'any' }).flows

test('a solo session work becomes a stored solo flow that only a caller asking for solo flows sees', async () => {
  const w = watch({ sessions: [rec('s-1')], feeds: { 's-1': WORK } })
  assert.equal(await w.tick(), 'done')
  const [f] = solo()
  assert.equal(f.id, 'solo-flin-1')
  assert.equal(f.title, 'FLIN-1')
  assert.equal(f.agent, 'side quest')
  assert.equal(f.status, 'open')
  assert.equal(f.solo.live, 'working')
  assert.deepEqual(f.nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 1 file'])
  assert.deepEqual(F.listFlows().flows, [])
  assert.deepEqual(w.logs, [])
})

test('the walkthrough takes the ticket title a source knows', async () => {
  await watch({ sessions: [rec('s-1')], feeds: { 's-1': WORK }, tickets: () => ({ 'FLIN-1': { title: 'Retire the race search secrets' } }) }).tick()
  assert.equal(solo()[0].title, 'Retire the race search secrets')
})

test('a pass with nothing new writes no file, so updatedAt only moves on a real change', async () => {
  const w = watch({ sessions: [rec('s-1')], feeds: { 's-1': WORK } })
  await w.tick()
  const file = path.join(F.FLOWS_DIR, 'solo-flin-1.json')
  const before = fs.readFileSync(file, 'utf8')
  await w.tick()
  await w.tick()
  assert.equal(fs.readFileSync(file, 'utf8'), before)
})

test('the coordinator, a coding agent, a pinned agent, the Ask chat and a headless run get no walkthrough', async () => {
  const sessions = [rec('s-1', { name: 'Master' }), rec('s-2', { name: 'Agent 1' }), rec('s-3', { pinned: true }), rec('s-4'), rec('s-5', { entrypoint: 'sdk-cli' })]
  const feeds = Object.fromEntries(sessions.map(s => [s.sessionId, WORK]))
  await watch({ sessions, feeds, ownIds: () => ['s-4'] }).tick()
  assert.deepEqual(solo(), [])
})

test('the flow says what its session is doing: idle, waiting on you, or quiet', async () => {
  const feeds = { 's-1': { events: WORK, mtime: STILL } }
  await watch({ sessions: [rec('s-1', { status: 'idle' })], feeds }).tick()
  assert.equal(solo()[0].solo.live, 'idle')
  await watch({ sessions: [rec('s-1', { status: 'idle' })], feeds, waits: () => [{ sessionId: 's-1', reason: 'May I run this?' }] }).tick()
  assert.equal(solo()[0].solo.live, 'waiting')
  await watch({ sessions: [rec('s-1', { status: 'busy' })], feeds }).tick()
  assert.equal(solo()[0].solo.live, 'quiet')
})

test('a walkthrough the user deleted is not written again while it waits in the archive, nor from old events after Delete for good', async () => {
  const sessions = [rec('s-1')]
  await watch({ sessions, feeds: { 's-1': WORK } }).tick()
  T.moveToTrash('solo-flin-1')
  // a restart in between: the read points come from the file
  const more = watch({ sessions, feeds: { 's-1': [...WORK, ev.edit(3410, 'b.js')] } })
  await more.tick()
  assert.deepEqual(solo(), [], 'not written again while it waits in the archive, even with new work')
  T.purge('solo-flin-1')
  await watch({ sessions, feeds: { 's-1': WORK } }).tick()
  assert.deepEqual(solo(), [], 'what was read before the delete does not come back')
  await more.tick()
  assert.deepEqual(solo()[0].nodes.map(n => n.title), ['Edited 1 file'], 'new work after that starts a new walkthrough, with the new step only')
})

test('an ordinary flow that already sits at a solo id is never written over, and that is said once', async () => {
  F.writeFlow({ id: 'solo-flin-1', title: 'An older flow', agent: 'Agent 1', tickets: [], status: 'open', why: '', createdAt: at(0), updatedAt: at(0), nodes: [{ id: 'n1', type: 'step', title: 'Built it', status: 'doing' }] })
  const w = watch({ sessions: [rec('s-1')], feeds: { 's-1': WORK } })
  await w.tick()
  await w.tick()
  assert.equal(F.readFlow('solo-flin-1').title, 'An older flow')
  assert.equal(F.readFlow('solo-flin-1').solo, undefined)
  assert.equal(w.logs.length, 1)
  assert.match(w.logs[0], /solo-flin-1 is not written/)
})

test('an archived walkthrough stays archived while its session keeps working', async () => {
  const sessions = [rec('s-1')]
  await watch({ sessions, feeds: { 's-1': WORK } }).tick()
  const f = F.readFlow('solo-flin-1')
  f.archivedAt = at(3500)
  F.writeFlow(f)
  await watch({ sessions, feeds: { 's-1': [...WORK, ev.edit(3410, 'b.js')] } }).tick()
  const now = F.readFlow('solo-flin-1')
  assert.equal(now.archivedAt, at(3500))
  assert.equal(now.nodes.at(-1).title, 'Edited 2 files')
})

test('a transcript that cannot be read is said once, and the other sessions still get their walkthrough', async () => {
  const w = watch({ sessions: [rec('s-1'), rec('s-2')], feeds: { 's-1': new Error('boom'), 's-2': WORK } })
  await w.tick()
  await w.tick()
  assert.equal(solo().length, 1)
  assert.deepEqual(w.logs, ['solo: the transcript of session s-1 could not be read: boom'])
})

test('a session with no transcript yet is not an error', async () => {
  const none = Object.assign(new Error('no such file'), { code: 'ENOENT' })
  const w = watch({ sessions: [rec('s-1'), rec('s-2')], feeds: { 's-1': none } })
  assert.equal(await w.tick(), 'done')
  assert.deepEqual(w.logs, [])
  assert.deepEqual(solo(), [])
})

test('a walkthrough finishes at once when its session is idle and its last commit landed', async () => {
  const facts = async (git, tasks) => new Map(tasks.map(t => [t.key, { newest: { name: 'fix/flin-1', sha: 'abc1234def0', at: at(3420) }, reached: { followup: false, dev: true, stage: false } }]))
  const w = watch({ sessions: [rec('s-1', { status: 'idle' })], feeds: { 's-1': { events: [...WORK, ev.commit(3420, 'abc1234')], mtime: STILL } }, facts })
  await w.tick()
  assert.equal(solo()[0].status, 'open') // the first pass has no open task to ask git about yet
  await w.tick()
  assert.equal(solo()[0].status, 'done')
})

test('a walkthrough whose branch tip is not its own commit waits out the thirty minutes', async () => {
  const facts = async (git, tasks) => new Map(tasks.map(t => [t.key, { newest: { name: 'fix/flin-1', sha: '9999999aaa0', at: at(3000) }, reached: { followup: true, dev: true, stage: false } }]))
  const w = watch({ sessions: [rec('s-1', { status: 'idle' })], feeds: { 's-1': { events: [...WORK, ev.commit(3420, 'abc1234')], mtime: STILL } }, facts })
  await w.tick()
  await w.tick()
  assert.equal(solo()[0].status, 'open')
})

test('git is not asked about a walkthrough that holds no commit', async () => {
  let asked = 0
  const w = watch({ sessions: [rec('s-1', { status: 'idle' })], feeds: { 's-1': { events: WORK, mtime: STILL } }, facts: async () => (asked++, new Map()) })
  await w.tick()
  await w.tick()
  assert.equal(asked, 0)
})

test('a landed check that fails is said once and counts as not landed', async () => {
  const w = watch({ sessions: [rec('s-1', { status: 'idle' })], feeds: { 's-1': { events: [...WORK, ev.commit(3420, 'abc1234')], mtime: STILL } }, facts: async () => { throw new Error('git is gone') } })
  await w.tick()
  await w.tick()
  assert.equal(solo()[0].status, 'open')
  assert.deepEqual(w.logs, ['solo: the landed check failed: git is gone'])
})

test('the watcher knows which walkthrough a session is on now', async () => {
  const w = watch({ sessions: [rec('s-1')], feeds: { 's-1': WORK } })
  assert.equal(w.walkthroughOf('s-1'), '')
  await w.tick()
  assert.equal(w.walkthroughOf('s-1'), 'solo-flin-1')
  assert.equal(w.walkthroughOf('nobody'), '')
})

test('a pass is skipped while the last one still runs', async () => {
  let open
  const gate = new Promise(r => (open = r))
  const w = watch({ sessions: [rec('s-1')], scan: async () => (await gate, null) })
  const first = w.tick()
  assert.equal(await w.tick(), 'busy')
  open()
  assert.equal(await first, 'done')
})

test('a pass that fails is said once, and the next pass still runs', async () => {
  let fail = true
  const w = watch({ sessions: async () => { if (fail) throw new Error('registry gone'); return [] } })
  assert.equal(await w.tick(), 'failed')
  assert.equal(await w.tick(), 'failed')
  assert.deepEqual(w.logs, ['solo: the pass failed: registry gone'])
  fail = false
  assert.equal(await w.tick(), 'done')
})
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `node --test test/solo-watch.test.mjs`
Expected: the 7 tests of Task 3 pass; the 17 new ones FAIL with `W.makeSoloWatch is not a function`.

- [ ] **Step 3: Implement**

In `solo-watch.mjs`, replace the import block

```js
import { writeAtomic } from './atomic-write.mjs'
import { DATA_DIR } from './flows.mjs'
import { SOLO } from './solo-flow.mjs'
```

with

```js
import { writeAtomic } from './atomic-write.mjs'
import { CONFIG } from './config.mjs'
import { gitFacts } from './flow-git.mjs'
import { treeKeys } from './flow-keys.mjs'
import { DATA_DIR, listFlows, readFlow, writeFlow } from './flows.mjs'
import { beat, registerLoop } from './heal-beats.mjs'
import { advance, isSolo, SOLO } from './solo-flow.mjs'
import { isTrashed } from './trash.mjs'
```

and add at the end of the file:

```js

// ═══ The watch ═══

const EVERY_MS = 20_000
const LANDED_EVERY_MS = 60_000 // git is asked this often at most: landed only finishes a flow sooner than 30 minutes
const FRESH_MS = 60_000 // server.mjs describeAgent: a transcript written this recently means the session is working

const ms = iso => Date.parse(iso)
/** The flow this session was last read on: the one it is on now, for Home's Walkthrough link. */
function newestFor(flows, sessionId) {
  let best = null
  for (const f of flows) {
    const at = ms(f.solo.sessions[sessionId]?.readTo)
    if (!Number.isNaN(at) && (!best || at > best.at)) best = { at, id: f.id }
  }
  return best?.id || ''
}
/** True when a flow file is at this id: one the store did not list as a solo flow, so not ours to write over. */
function taken(id) {
  try {
    return readFlow(id) != null
  } catch {
    return true // a file that does not parse is still a file
  }
}

/**
 * The solo watcher: tick() is one pass (it resolves 'busy' when one is running already, and never rejects), start()
 * runs one now and every 20 seconds, walkthroughOf(sessionId) is the flow a session is on now. `deps` are the
 * server's own readers (server.mjs builds them), so a test can stand in for each.
 */
export function makeSoloWatch({ sessions, scan, waits = () => [], worktrees = async () => [], tickets = () => ({}), git, facts = gitFacts, ownIds = () => [], config = () => CONFIG, now = () => Date.now(), log = console.error, every = EVERY_MS, readFile = READ_FILE } = {}) {
  let ticking = false
  let points = null // session id -> ISO, read from the file on the first pass
  let open = [] // the open tasks that hold a commit, as of the last pass: what git is asked about
  let landed = new Map() // task key -> true when its last commit landed
  let landedAt = 0
  let onNow = new Map() // session id -> the flow it is on now
  const said = new Set() // each failure is said ONCE, and again only after it went away

  function say(key, line) {
    if (said.has(key)) return
    said.add(key)
    log(line)
  }

  /** The solo sessions with their events and what each is doing. One whose transcript cannot be read is left out. */
  async function gather(solo, trees, at) {
    const waiting = new Set(waits().map(w => w.sessionId)) // after sessions(): the server's list of waits is read from it
    const out = []
    for (const s of solo) {
      try {
        const sc = await scan(s, trees)
        said.delete(`scan:${s.sessionId}`)
        if (!sc) continue // no transcript yet: a session opened and not spoken to
        const working = s.status === 'busy' || (sc.mtime != null && at - ms(sc.mtime) < FRESH_MS)
        out.push({ sessionId: s.sessionId, name: s.name, events: sc.feed.events, live: liveWord({ status: s.status, working, transcriptAt: sc.mtime, waiting: waiting.has(s.sessionId) }, at) })
      } catch (err) {
        if (err?.code === 'ENOENT') continue // the same: its transcript file is not there yet
        say(`scan:${s.sessionId}`, `solo: the transcript of session ${s.sessionId} could not be read: ${err?.message || err}`)
      }
    }
    return out
  }

  /** Ask git which open tasks landed, once a minute at most. A check that fails counts as nothing landed. */
  async function refreshLanded(trees, at) {
    if (!open.length) {
      landed = new Map()
      return
    }
    if (at - landedAt < LANDED_EVERY_MS) return
    landedAt = at
    try {
      const found = await facts(git, open, Math.min(...open.map(t => t.firstT)), trees)
      landed = new Map(open.map(t => [t.key, hasLanded(found.get(t.key), t.sha)]))
      said.delete('landed')
    } catch (err) {
      landed = new Map()
      say('landed', `solo: the landed check failed: ${err?.message || err}`)
    }
  }

  /**
   * Read the stored walkthroughs, work out what changed, write it. ⚠️ ONE synchronous block, no await: a press on
   * Archive or Delete is handled before it or after it, never in the middle, so the watcher cannot write a flow back
   * over the user's change.
   */
  function store(solo, trees, at) {
    const stored = listFlows({ solo: true, archived: 'any' }).flows.map(({ derived, ...flow }) => flow) // `derived` is listFlows' own: never stored
    const known = new Set(stored.map(f => f.id))
    const titles = tickets()
    const ctx = {
      ...treeKeys(trees),
      titleOf: key => (key.startsWith('wt:') ? '' : key.split('+').map(id => titles[id]?.title).find(Boolean) || ''),
      landed: key => landed.get(key) === true,
    }
    const changed = advance({ sessions: solo, stored, trashed: { has: isTrashed }, readPoints: points, now: at, ctx })
    const after = new Map(stored.map(f => [f.id, f]))
    for (const flow of changed) {
      // A file is at this id that the store did not list as a walkthrough: an older ordinary flow, or one that no
      // longer validates. Never written over.
      if (!known.has(flow.id) && taken(flow.id)) {
        say(`taken:${flow.id}`, `solo: ${flow.id} is not written: a flow that is not a walkthrough already has that id.`)
        continue
      }
      try {
        writeFlow(flow)
        after.set(flow.id, flow)
        said.delete(`write:${flow.id}`)
      } catch (err) {
        say(`write:${flow.id}`, `solo: ${flow.id} could not be written: ${err?.message || err}`)
      }
    }
    const flows = [...after.values()]
    const moved = bumpReadPoints(points, flows)
    const cut = pruneReadPoints(points, at)
    if (moved || cut) saveReadPoints(points, readFile)
    open = flows
      .filter(f => f.status !== 'done' && f.solo.task !== 'none')
      .map(f => ({ key: f.solo.task, ids: f.tickets || [], firstT: ms(f.createdAt), sha: lastCommit(f) }))
      .filter(t => t.sha && Number.isFinite(t.firstT))
    onNow = new Map(solo.map(s => [s.sessionId, newestFor(flows, s.sessionId)]).filter(([, id]) => id))
  }

  async function tick() {
    if (ticking) return 'busy'
    ticking = true
    const t = Date.now()
    try {
      const at = now()
      points ??= loadReadPoints(readFile)
      const c = config()
      const own = new Set(ownIds())
      // `own`: a run the dashboard itself started. The Ask drawer chat is known by its id; any headless run says
      // sdk-cli (a walkthrough is for a session someone sits in).
      const solo = (await sessions()).filter(s => isSolo({ ...s, own: own.has(s.sessionId) || s.entrypoint === 'sdk-cli' }, c))
      const trees = solo.length || open.length ? await worktrees() : []
      const read = await gather(solo, trees, at)
      await refreshLanded(trees, at)
      store(read, trees, at)
      said.delete('pass')
      return 'done'
    } catch (err) {
      say('pass', `solo: the pass failed: ${err?.message || err}`)
      return 'failed'
    } finally {
      ticking = false
      beat('solo', Date.now() - t) // the watchdog's heartbeat (heal-beats.mjs)
    }
  }

  function start() {
    // the watchdog's one restart drops a hung pass's guard and runs one more
    registerLoop('solo', { label: 'Solo walkthroughs (a flow for work done without the orchestration)', everyMs: every, restart: () => ((ticking = false), tick()) })
    void tick()
    return setInterval(() => void tick(), every).unref()
  }

  return { tick, start, walkthroughOf: sessionId => onNow.get(sessionId) || '' }
}
```

- [ ] **Step 4: Run the tests and see them pass**

Run: `node --test test/solo-watch.test.mjs`
Expected: 24 tests pass.
Run: `node --test test/flows-solo.test.mjs`
Expected: all pass. This is the guard: `solo-watch.mjs` is on the allow list for `listFlows({ solo })` and does not call `listFlowIds(`.

- [ ] **Step 5: Commit**

```bash
git add solo-watch.mjs test/solo-watch.test.mjs
git commit -m "Run one pass of the solo watcher: read the sessions, write what changed"
```

---

### Task 5: The routes serve solo flows only when asked, and let the page do only what a user may

**Files:**
- Modify: `factory-routes.mjs` (the constant near line 157, the dispatch near line 187, `filterOf`, `flowList`, `showFlow`)
- Modify: `trash-routes.mjs` (the header comment, `deleteRoute`, `archiveList`, `trashedFlow`)
- Create: `test/solo-routes.test.mjs`

**Interfaces:**
- Consumes: `listFlows({ ..., solo })` (`true`, `'any'` or left out), `readFlow(id)`.
- Produces:
  - `GET /api/flows` lists no solo flow (unchanged for every caller). `GET /api/flows?solo=1` lists only solo flows, `?solo=any` both.
  - A solo flow in any answer (`/api/flows`, `/api/flows/<id>`, a deleted one read back) carries NO `route` and NO `progress` field.
  - `POST /api/flows/<id>/<action>` on a solo flow, for any action but `archive` and `delete`: `409 { error: 'A solo walkthrough is written by the dashboard: it can only be archived or deleted.' }`.
  - `GET /api/archive` lists archived solo flows too.
  - Deleting an open solo flow queues no stop line (`relay.queueDeleted` is not called).

- [ ] **Step 1: Write the failing tests**

Create `test/solo-routes.test.mjs`:

```js
// Tests for how the flow routes treat a solo walkthrough (factory-routes.mjs, trash-routes.mjs): listed only when
// asked, never given a route, archived and deleted like any flow, and refused every other write. A real http server
// on port 0 calls factoryRoute with a recording relay. FACTORY_DATA_DIR points at a fresh temp folder BEFORE the
// imports, so no test touches the real data/ folder.

import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'

process.env.FACTORY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'solo-routes-test-'))
const F = await import('../flows.mjs')
const T = await import('../trash.mjs')
const { factoryRoute } = await import('../factory-routes.mjs')

const AT = '2026-12-22T01:00:00.000Z'
const flow = (id, extra = {}) => ({
  id, title: 'A task', agent: 'Agent 1', tickets: [], status: 'open', why: '', createdAt: AT, updatedAt: AT,
  nodes: [{ id: 'n1', type: 'step', title: 'Explored', status: 'doing' }], ...extra,
})
const soloFlow = (id, extra = {}) => flow(id, { agent: 'side quest', solo: { task: 'FLIN-1', sessions: { 's-1': { readTo: AT } }, lastAt: AT, folded: 0, seq: 1, live: 'working' }, ...extra })

const calls = []
const relay = {
  queue: (...a) => calls.push(['queue', ...a]),
  queueStatus: (...a) => calls.push(['queueStatus', ...a]),
  queueRequest: (...a) => calls.push(['queueRequest', ...a]),
  queueDeleted: (...a) => calls.push(['queueDeleted', ...a]),
  drop: (...a) => calls.push(['drop', ...a]),
  deliverNow: async () => ({ ok: true }),
}

let server
let base
before(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    if (!(await factoryRoute(req, res, url, { relay }))) res.writeHead(404).end('not found')
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => {
  server.close()
  fs.rmSync(F.DATA_DIR, { recursive: true, force: true })
})
beforeEach(() => {
  calls.length = 0
  fs.rmSync(F.FLOWS_DIR, { recursive: true, force: true })
  fs.rmSync(T.TRASH_DIR, { recursive: true, force: true })
  F.writeFlow(flow('plain'))
  F.writeFlow(soloFlow('solo-flin-1'))
})

const get = async p => {
  const r = await fetch(base + p)
  return { status: r.status, body: await r.json() }
}
const post = async (p, body = {}) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: r.status, body: await r.json() }
}
const ids = body => body.flows.map(f => f.id).sort()

test('the list leaves solo flows out unless asked: solo=1 is only them, solo=any is both', async () => {
  assert.deepEqual(ids((await get('/api/flows')).body), ['plain'])
  assert.deepEqual(ids((await get('/api/flows?solo=1')).body), ['solo-flin-1'])
  assert.deepEqual(ids((await get('/api/flows?solo=any')).body), ['plain', 'solo-flin-1'])
  assert.deepEqual(ids((await get('/api/flows?solo=yes')).body), ['plain'])
})

test('a solo flow is never given a route: an orchestrated flow has one, a walkthrough has none', async () => {
  const { body } = await get('/api/flows?solo=any')
  const plain = body.flows.find(f => f.id === 'plain')
  const solo = body.flows.find(f => f.id === 'solo-flin-1')
  assert.ok(Array.isArray(plain.progress))
  assert.equal('route' in solo, false)
  assert.equal('progress' in solo, false)
  assert.ok(solo.derived)
  const one = (await get('/api/flows/solo-flin-1')).body
  assert.equal(one.solo.task, 'FLIN-1')
  assert.equal('route' in one, false)
  assert.equal('progress' in one, false)
  assert.ok(one.derived)
  assert.ok(Array.isArray((await get('/api/flows/plain')).body.progress))
})

test('every write to a solo flow but archive and delete is refused, and changes nothing', async () => {
  const before = fs.readFileSync(path.join(F.FLOWS_DIR, 'solo-flin-1.json'), 'utf8')
  const writes = [['status', { status: 'done' }], ['status', { node: 'n1', status: 'done' }], ['drop', {}], ['answer', { node: 'n1', answer: 'yes' }], ['verify', { node: 'n1', verified: true }], ['request-tests', {}], ['complete', {}], ['hand', {}]]
  for (const [action, body] of writes) {
    const r = await post(`/api/flows/solo-flin-1/${action}`, body)
    assert.equal(r.status, 409, action)
    assert.equal(r.body.error, 'A solo walkthrough is written by the dashboard: it can only be archived or deleted.', action)
  }
  assert.equal(fs.readFileSync(path.join(F.FLOWS_DIR, 'solo-flin-1.json'), 'utf8'), before)
  assert.deepEqual(calls, [])
  assert.equal((await post('/api/flows/plain/drop')).status, 200) // an orchestrated flow is unchanged
})

test('a solo flow is archived like any flow, and the flow archive lists it', async () => {
  const r = await post('/api/flows/solo-flin-1/archive', { archived: true })
  assert.equal(r.status, 200)
  assert.ok(r.body.archivedAt)
  const list = (await get('/api/flows?solo=any')).body
  assert.deepEqual(ids(list), ['plain'])
  assert.equal(list.counts.archived, 1)
  assert.deepEqual((await get('/api/archive')).body.archived.map(f => f.id), ['solo-flin-1'])
  assert.equal((await post('/api/flows/solo-flin-1/archive', { archived: false })).status, 200)
  assert.deepEqual(ids((await get('/api/flows?solo=any')).body), ['plain', 'solo-flin-1'])
})

test('deleting an open solo flow asks first, then sends no stop line to anyone', async () => {
  const ask = await post('/api/flows/solo-flin-1/delete')
  assert.equal(ask.body.needsConfirm, true)
  assert.match(ask.body.message, /A session may still be working on this/)
  const done = await post('/api/flows/solo-flin-1/delete', { confirm: true })
  assert.equal(done.body.ok, true)
  assert.equal(T.isTrashed('solo-flin-1'), true)
  assert.equal(calls.some(c => c[0] === 'queueDeleted'), false)
  await post('/api/flows/plain/delete', { confirm: true })
  assert.deepEqual(calls.filter(c => c[0] === 'queueDeleted').map(c => c[1]), ['plain']) // an orchestrated flow still tells its agent
})

test('a deleted solo flow opens read-only with no route, and comes back on restore', async () => {
  await post('/api/flows/solo-flin-1/delete', { confirm: true })
  const gone = (await get('/api/flows/solo-flin-1')).body
  assert.ok(gone.deletedAt)
  assert.equal('route' in gone, false)
  assert.equal('progress' in gone, false)
  assert.equal((await post('/api/trash/solo-flin-1/restore')).status, 200)
  assert.deepEqual(ids((await get('/api/flows?solo=1')).body), ['solo-flin-1'])
})
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `node --test test/solo-routes.test.mjs`
Expected: all 6 FAIL. The first on `?solo=1` (the list ignores it and answers `['plain']`), the second finds `route` on the solo flow, the third gets 200 or 400 where it wants 409, the fourth finds an empty archive list, the fifth a message that names the agent and a `queueDeleted` call, the sixth a `route` on the deleted flow.

- [ ] **Step 3: Implement**

In `factory-routes.mjs`, under the line `const USER_ONLY = new Set(['hand', 'senior-release', 'complete'])`, add:

```js
// A solo walkthrough (a flow with a `solo` field) is the dashboard's to write (solo-watch.mjs). The page may archive
// and delete it, as on every flow; every other write to one is refused, or the watcher's next pass would undo it.
const SOLO_LOCKED = 'A solo walkthrough is written by the dashboard: it can only be archived or deleted.'
```

In `factoryRoute`, right after the line

```js
    if (action === 'delete' && post) return send(res, deleteRoute(id, await body(req), relay)), true
```

add

```js
    if (flowPath && action && post && readFlow(id)?.solo) return json(res, 409, { error: SOLO_LOCKED }), true
```

Replace `filterOf` with

```js
function filterOf(q) {
  // solo: left out, the orchestration's flows only (every caller but the Flows page); `1`, only solo walkthroughs; `any`, both
  const solo = q.get('solo') === 'any' ? 'any' : q.get('solo') === '1'
  return { open: q.get('open') === '1', waiting: q.get('waiting') === '1', agent: q.get('agent') || undefined, ticket: q.get('ticket') || undefined, archived: q.get('archived') === '1', solo }
}
```

In `flowList`, replace

```js
  return { flows: flows.map(f => ({ ...f, ...withRoute(f, graph) })), invalid, counts }
```

with

```js
  // ⚠️ A solo flow gets NO route: withRoute infers one for any flow, and a guessed route would keep a finished
  // walkthrough on the board as still on its way (public/flow-board.js groups by route when there is one).
  return { flows: flows.map(f => (f.solo ? f : { ...f, ...withRoute(f, graph) })), invalid, counts }
```

In `showFlow`, replace

```js
  json(res, 200, { ...flow, derived: derive(flow), ...withRoute(flow, pipelineGraph(CONFIG)) })
```

with

```js
  json(res, 200, { ...flow, derived: derive(flow), ...(flow.solo ? {} : withRoute(flow, pipelineGraph(CONFIG))) }) // no route for a solo flow (flowList)
```

In `trash-routes.mjs`, in `deleteRoute` replace

```js
  if (working && b?.confirm !== true) {
    return ok({ ok: false, needsConfirm: true, message: `${flow.agent} may still be working on this. Delete it anyway?` })
  }
  const { deletedAt } = moveToTrash(id)
  relay.drop(id)
  if (working && flow.agent !== CONFIG.factory.chat.name) relay.queueDeleted(id, flow.title, flow.agent)
```

with

```js
  if (working && b?.confirm !== true) {
    // a solo walkthrough has no agent to name: the dashboard writes it, and stops while it waits in the archive
    const who = flow.solo ? 'A session' : flow.agent
    return ok({ ok: false, needsConfirm: true, message: `${who} may still be working on this. Delete it anyway?` })
  }
  const { deletedAt } = moveToTrash(id)
  relay.drop(id)
  // never for a solo flow: its session did not write it, so a stop line would be a paid turn about nothing
  if (working && !flow.solo && flow.agent !== CONFIG.factory.chat.name) relay.queueDeleted(id, flow.title, flow.agent)
```

In `archiveList`, replace

```js
  const archived = listFlows({ archived: true }).flows.map(archivedRow).sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt)))
```

with

```js
  // solo walkthroughs too: the page can archive one, so the archive must be able to give it back
  const archived = listFlows({ archived: true, solo: 'any' }).flows.map(archivedRow).sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt)))
```

In `trashedFlow`, replace

```js
  return ok({ ...flow, derived: derive(flow), ...withRoute(flow, pipelineGraph(CONFIG)) })
```

with

```js
  return ok({ ...flow, derived: derive(flow), ...(flow.solo ? {} : withRoute(flow, pipelineGraph(CONFIG))) }) // no route for a solo flow
```

In the header comment of `trash-routes.mjs`, after the paragraph that ends `Only these routes archive or delete: no agent command does.`, add:

```js
//
// A solo walkthrough (a flow with a `solo` field, written by solo-watch.mjs) is archived, deleted and restored here
// like any flow, with two differences: no stop line is ever queued for one, and it is never given a route.
```

- [ ] **Step 4: Run the tests and see them pass**

Run: `node --test test/solo-routes.test.mjs test/trash-routes.test.mjs test/routes.test.mjs test/flows-solo.test.mjs`
Expected: all pass. `test/flows-solo.test.mjs` holds the guard: `trash-routes.mjs` is on the allow list for `listFlows({ ..., solo })`.

- [ ] **Step 5: Commit**

```bash
git add factory-routes.mjs trash-routes.mjs test/solo-routes.test.mjs
git commit -m "Serve solo flows only when asked, without a route, and refuse every write but archive and delete"
```

---

### Task 6: Switch the watcher on in the server

`server.mjs` listens when it is imported, so no test imports it. The test here reads its source, as the repo's other wiring tests do.

**Files:**
- Modify: `server.mjs` (an import near line 54, the watcher after line 266, one line in `buildStatus` near line 542, one start line near line 1056)
- Modify: `heal-beats.mjs` (the header comment)
- Create: `test/solo-wiring.test.mjs`

**Interfaces:**
- Consumes: `makeSoloWatch(deps)` (Task 4). In `server.mjs`, all module-private: `liveSessions()`, `listWorktrees()`, `loadSources()` (sync, `{ tickets }`), `waitingNow()`, `git`, and the imports `transcriptFile`, `scanTranscript`, `chatStatus`, `path`.
- Produces: every agent record of `GET /api/status` carries `walkthrough`: the id of the solo flow that session is on now, or `null`. Task 9 reads it.

- [ ] **Step 1: Write the failing test**

Create `test/solo-wiring.test.mjs`:

```js
// The solo watcher's wiring in server.mjs, read from the source: server.mjs listens on import, so it cannot be
// imported here. What the watcher DOES is tested in solo-watch.test.mjs.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8')
const server = read('server.mjs')

test('the server builds the solo watcher from its own readers and starts it', () => {
  assert.match(server, /import \{ makeSoloWatch \} from '\.\/solo-watch\.mjs'/)
  const made = server.slice(server.indexOf('const soloWatch = makeSoloWatch({'))
  const block = made.slice(0, made.indexOf('\n})') + 3)
  for (const dep of ['sessions: liveSessions', 'waits: waitingNow', 'worktrees: listWorktrees', 'tickets: () => loadSources().tickets', 'git,', 'ownIds: () => [chatStatus().sessionId].filter(Boolean)']) {
    assert.ok(block.includes(dep), dep)
  }
  assert.match(block, /scan: async \(s, trees\) =>/)
  assert.match(server, /^soloWatch\.start\(\)/m)
})

test('the watcher is built before the first request can ask for a status', () => {
  assert.ok(server.indexOf('const soloWatch = makeSoloWatch({') < server.indexOf('async function buildStatus('), 'above buildStatus, which reads it')
})

test('each status record says which walkthrough its session is on', () => {
  assert.ok(server.includes('a.walkthrough = soloWatch.walkthroughOf(a.sessionId) || null'))
})

test('the new files are on the syntax check, and the loop is in the list of heartbeats', () => {
  const list = JSON.parse(read('package.json')).checkList
  assert.ok(list.includes('node --check solo-watch.mjs'))
  assert.match(read('heal-beats.mjs'), /\/\/ {3}solo {6}the solo walkthrough watch, every 20 seconds \(solo-watch\.mjs\)/)
})
```

- [ ] **Step 2: Run the test and see it fail**

Run: `node --test test/solo-wiring.test.mjs`
Expected: the first three tests FAIL (no import, no `soloWatch`); the fourth fails on the `heal-beats.mjs` line.

- [ ] **Step 3: Implement**

In `server.mjs`, after the line `import { startReworkWatch } from './qa-rework.mjs'`, add:

```js
import { makeSoloWatch } from './solo-watch.mjs' // solo walkthroughs: a flow for work a session does without the orchestration
```

After the line that starts `useSessionReplies({ replies: makeSessionReplies(` (it follows `useWaitingSessions(waitingNow)`), add:

```js

// Solo walkthroughs (solo-watch.mjs): every 20 seconds, a flow for each task a session works on alone. It reads the
// same cached transcript scans as the status below, and it is the only writer of a flow with a `solo` field.
const soloWatch = makeSoloWatch({
  sessions: liveSessions,
  scan: async (s, trees) => {
    const file = await transcriptFile(s)
    return file ? scanTranscript(file, String(s.cwd || '').toLowerCase(), new Set(trees.map(w => path.basename(w.path)))) : null
  },
  waits: waitingNow,
  worktrees: listWorktrees,
  tickets: () => loadSources().tickets,
  git,
  ownIds: () => [chatStatus().sessionId].filter(Boolean), // the Ask drawer chat: the one dashboard run that keeps a transcript
})
```

In `buildStatus`, in the `for (const a of agents)` loop, right before the line `stripInternal(a)`, add:

```js
    a.walkthrough = soloWatch.walkthroughOf(a.sessionId) || null // a solo session's flow (solo-watch.mjs): Home links to it
```

After the line that starts `predictRoute.start()`, add:

```js
soloWatch.start() // solo walkthroughs: a pass now and every 20 seconds (solo-watch.mjs)
```

In `heal-beats.mjs`, in the header comment, after the line

```js
//   rework    the QA rework watch, every 15 seconds (qa-rework.mjs)
```

add

```js
//   solo      the solo walkthrough watch, every 20 seconds (solo-watch.mjs)
```

Check that `git`, `liveSessions`, `listWorktrees`, `loadSources` and `waitingNow` are all defined in `server.mjs` above or as function declarations (`git` is a `const` near line 124, `waitingNow` a `const` just above the new block; the other three are `function` declarations, which hoist). Run `node --check server.mjs`.

- [ ] **Step 4: Run the tests and see them pass**

Run: `node --test test/solo-wiring.test.mjs`
Expected: 4 tests pass.
Run: `node tools/check.mjs`
Expected: no error.
Run: `node --test test/*.test.mjs`
Expected: the whole suite passes (see the note on `test/subagent-routes.test.mjs` in Global Constraints).

- [ ] **Step 5: Commit**

```bash
git add server.mjs heal-beats.mjs test/solo-wiring.test.mjs
git commit -m "Switch the solo watcher on in the server and say on each status record which walkthrough a session is on"
```

---

### Task 7: The board: the filter, the solo card and the Solo column

**Files:**
- Create: `public/flow-solo.js`
- Create: `public/flow-solo.css`
- Create: `test/flow-solo-ui.test.mjs`
- Modify: `public/flows.js` (`load` line 71, `renderBoard` lines 159-178, `onBoardClick` line 404)
- Modify: `public/flows-page.js` (lines 13-16 and the status help)
- Modify: `public/index.html` (one stylesheet link, one script)
- Modify: `package.json` (`checkList`)

**Interfaces:**
- Consumes: `GET /api/flows?solo=any` (Task 5): solo flows carry `solo` and no `progress`. `window.FlowBoard.clip`, `.acts(f, asking)`, `.groups(flows)`; `window.Shell.ago(iso)`; `window.Terms.html(escaped)`.
- Produces `window.FlowSolo`:
  - `FILTERS` (`['all', 'orchestrated', 'solo']`)
  - `filter.get()` and `filter.set(v)`: the remembered choice, `localStorage` key `flows.filter`, `'all'` when unset or unreadable
  - `pick(flows, which)`: the flows that filter shows
  - `switchHtml(which)`: the three buttons, each `data-filter`
  - `card(f, { asking })`, `small(f, { asking })`: a solo flow's card and its Done tile
  - `column(list, { asking })`: the Solo column, `''` for an empty list
  - `count(f)`, `live(f)`, `dot(f)`, `latest(f)`: the step count, the live word in effect, the dot markup, the newest step line. Task 8 reuses `count`, `live` and `dot`.

- [ ] **Step 1: Write the failing tests**

Create `test/flow-solo-ui.test.mjs`:

```js
// Tests for the solo walkthrough's page parts: the board (public/flow-solo.js) and the opened flow (public/flow-live.js,
// flow-tabs.js, flow-head.js). Browser scripts, run in a vm with a bare window, as flow-board.test.mjs does. The
// wiring into flows.js, flows-page.js, index.html and package.json is read from the source.
// Spec: docs/superpowers/specs/2026-12-18-solo-walkthrough-design.md, section 5.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PUBLIC = path.join(HERE, '..', 'public')
const read = f => fs.readFileSync(path.join(PUBLIC, f), 'utf8')
const memory = new Map()
const window = {}
const ctx = { window, localStorage: { getItem: k => (memory.has(k) ? memory.get(k) : null), setItem: (k, v) => memory.set(k, String(v)) }, URL }
const load = files => { for (const f of files) vm.runInNewContext(read(f), ctx) }
load(['shell.js', 'terms.js', 'flow-route.js', 'flow-board.js', 'flow-solo.js'])
const S = window.FlowSolo

const AT = new Date(Date.now() - 120_000).toISOString()
const soloFlow = (extra = {}) => ({
  id: 'solo-flin-289', title: 'Retire the race search secrets', agent: 'Solo', tickets: ['FLIN-289'], status: 'open', updatedAt: AT,
  nodes: [
    { id: 'n12', type: 'note', title: 'You asked: retire the secrets', solo: { kind: 'brief', t: AT, t2: AT } },
    { id: 'n13', type: 'step', title: 'Edited 3 files', status: 'done', why: 'Removed both keys from the config.', solo: { kind: 'edit', t: AT, t2: AT, files: ['a', 'b', 'c'] } },
    { id: 'n14', type: 'check', title: 'Ran tests: passed', status: 'doing', why: 'Full suite is green, checking the browser next.', solo: { kind: 'test', t: AT, t2: AT, verdict: 'passed' } },
  ],
  output: { story: [{ id: 's1', who: 'Solo', did: 'Removed both keys from the config.', at: AT }, { id: 's2', who: 'Solo', did: 'Full suite is green, checking the browser next.', at: AT }] },
  solo: { task: 'FLIN-289', sessions: { 's-1': { readTo: AT } }, lastAt: AT, folded: 11, seq: 14, live: 'working' },
  ...extra,
})
const plain = (extra = {}) => ({ id: 'dark', title: 'Add a dark mode toggle', agent: 'Agent 3', status: 'open', updatedAt: AT, nodes: [], ...extra })
const text = h => h.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()

// ═══ the filter ═══

test('the filter opens on All, remembers a choice under flows.filter, and ignores anything else', () => {
  memory.clear()
  assert.equal(S.filter.get(), 'all')
  S.filter.set('solo')
  assert.equal(memory.get('flows.filter'), '"solo"')
  assert.equal(S.filter.get(), 'solo')
  S.filter.set('everything')
  assert.equal(S.filter.get(), 'solo')
  memory.set('flows.filter', '"nonsense"')
  assert.equal(S.filter.get(), 'all')
  memory.set('flows.filter', '{ not json')
  assert.equal(S.filter.get(), 'all')
})

test('the filter picks all flows, only orchestrated ones, or only solo ones', () => {
  const flows = [plain(), soloFlow()]
  assert.deepEqual(S.pick(flows, 'all').map(f => f.id), ['dark', 'solo-flin-289'])
  assert.deepEqual(S.pick(flows, 'orchestrated').map(f => f.id), ['dark'])
  assert.deepEqual(S.pick(flows, 'solo').map(f => f.id), ['solo-flin-289'])
  assert.equal(S.pick(undefined, 'all').length, 0) // an array made inside the vm: compare its length, not the array
})

test('the switch is three buttons, All, Orchestrated and Solo, with the current one pressed', () => {
  const h = S.switchHtml('solo')
  assert.equal(text(h), 'All Orchestrated Solo')
  assert.deepEqual([...h.matchAll(/data-filter="(\w+)" aria-pressed="(\w+)"/g)].map(m => `${m[1]}:${m[2]}`), ['all:false', 'orchestrated:false', 'solo:true'])
  assert.match(h, /role="group" aria-label="Which flows to show"/)
})

// ═══ the card ═══

test('a solo card shows the title, the Solo mark, the newest note, the live dot with the latest step, who and how many steps', () => {
  const h = S.card(soloFlow())
  assert.match(h, /data-open="solo-flin-289"/)
  assert.match(h, /<span class="fl-card-title">Retire the race search secrets<\/span><span class="fl-chip neutral sl-mark">Solo<\/span>/)
  assert.match(h, /class="fl-card-story" data-line="Full suite is green, checking the browser next\."/)
  assert.match(h, /<i class="sl-dot" data-live="working" role="img" aria-label="Working now"><\/i>Ran tests: passed · \d+m/)
  assert.match(text(h), /Solo · 14 steps/)
})

test('a solo card has no route strip and no progress bar, and keeps Archive and Delete', () => {
  const h = S.card(soloFlow())
  assert.equal(h.includes('fl-bar'), false)
  assert.equal(h.includes('rt-'), false)
  assert.match(h, /data-card-archive="solo-flin-289"/)
  assert.match(h, /data-card-delete="solo-flin-289"/)
})

test('the dot is amber when the session waits on you, steady when quiet, and gone when idle or done', () => {
  assert.match(S.card(soloFlow({ solo: { ...soloFlow().solo, live: 'waiting' } })), /data-live="waiting" role="img" aria-label="Waiting on you"/)
  assert.match(S.card(soloFlow({ solo: { ...soloFlow().solo, live: 'quiet' } })), /data-live="quiet"/)
  assert.equal(S.card(soloFlow({ solo: { ...soloFlow().solo, live: 'idle' } })).includes('sl-dot'), false)
  assert.equal(S.card(soloFlow({ status: 'done' })).includes('sl-dot'), false) // done: whatever the last pass said
})

test('a card whose Delete waits on the question shows the question', () => {
  const h = S.card(soloFlow(), { asking: { id: 'solo-flin-289', message: 'A session may still be working on this. Delete it anyway?' } })
  assert.match(h, /A session may still be working on this/)
  assert.match(h, /data-card-delete="solo-flin-289" data-confirmed/)
})

test('one step is said in the singular, and a flow with no note has no story line', () => {
  const f = soloFlow({ nodes: [soloFlow().nodes[2]], output: {}, solo: { ...soloFlow().solo, folded: 0 } })
  assert.match(text(S.card(f)), /Solo · 1 step$|Solo · 1 step /)
  assert.equal(S.card(f).includes('fl-card-story'), false)
})

test('the Done tile of a solo flow carries the Solo mark, its step count and its two actions', () => {
  const h = S.small(soloFlow({ status: 'done' }))
  assert.match(h, /class="fl-small" data-open="solo-flin-289"/)
  assert.match(h, /sl-mark/)
  assert.match(text(h), /Solo · 14 steps · \d+m/)
  assert.match(h, /data-card-archive="solo-flin-289"/)
})

// ═══ where it sits ═══

test('solo flows get one column, named Solo, and none when there is nothing in it', () => {
  assert.equal(S.column([], {}), '')
  const h = S.column([soloFlow(), soloFlow({ id: 'solo-b' })], {})
  assert.match(text(h), /^Solo · 2 /)
  assert.equal((h.match(/class="fl-card sl-card"/g) || []).length, 2)
})

test('a solo flow is grouped by status: open is on the board, done is under Done, an archived one is off', () => {
  const g = window.FlowBoard.groups([soloFlow(), soloFlow({ id: 'solo-b', status: 'done' }), soloFlow({ id: 'solo-c', archivedAt: AT })])
  assert.deepEqual(g.live.map(f => f.id), ['solo-flin-289'])
  assert.deepEqual(g.done.map(f => f.id), ['solo-b'])
  assert.deepEqual(g.dropped, [])
})

// ═══ the wiring ═══

test('the board asks for solo flows, draws the switch and the Solo column, and the head count follows the filter', () => {
  const flows = read('flows.js')
  assert.ok(flows.includes("fetch('/api/flows?solo=any')"))
  assert.ok(flows.includes('window.FlowSolo.pick(data.flows, which)'))
  assert.ok(flows.includes('window.FlowSolo.switchHtml(which)'))
  assert.ok(flows.includes('window.FlowSolo.column('))
  assert.ok(flows.includes("e.target.closest('[data-filter]')"))
  assert.ok(read('flows-page.js').includes('window.FlowSolo.pick('))
})

test('the new files are loaded in order and are on the syntax check', () => {
  const html = read('index.html')
  const at = name => html.indexOf(`<script src="${name}"></script>`)
  assert.ok(at('flow-board.js') > 0 && at('flow-board.js') < at('flow-solo.js') && at('flow-solo.js') < at('flows.js'))
  assert.ok(html.includes('<link rel="stylesheet" href="flow-solo.css">'))
  const list = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'package.json'), 'utf8')).checkList
  assert.ok(list.includes('node --check public/flow-solo.js'))
})
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `node --test test/flow-solo-ui.test.mjs`
Expected: FAIL at the top, `ENOENT ... public/flow-solo.js`.

- [ ] **Step 3: Write `public/flow-solo.js`**

```js
// Solo walkthroughs on the Flows board (flows.js draws these). A solo flow is one the dashboard wrote for a session
// working alone (solo-watch.mjs): it has a `solo` field and no route, so its card drops the route strip and the
// progress bar and says what the session is doing instead.
//
//   ┌───────────────────────────────────────────────┐
//   │ Retire the race search secrets          [Solo]│  the title, the Solo mark
//   │ Full suite is green, checking the browser…     │  the newest note
//   │ ● Ran tests: passed · 2m                       │  the live dot and the latest step
//   │ Solo · 14 steps                                │  who, and how many steps
//   │                               Archive   Delete │
//   └───────────────────────────────────────────────┘
//
//   filter.get / set       All, Orchestrated or Solo: remembered in localStorage `flows.filter`, All when unset
//   pick(flows, which)     the flows that choice shows
//   switchHtml(which)      the switch at the top of the board
//   card(f, { asking })    the card; small(f, { asking }) its tile under Done
//   column(list, opts)     the board's ONE Solo column, after the agents' columns; '' when it would be empty
//   count(f)               its steps, the folded ones included
//   live(f), dot(f)        the live word in effect (idle once the flow is done) and its dot: green and breathing for
//                          working, steady green for quiet, amber for waiting, none when idle (flow-solo.css; the
//                          colours of the Agents diagram, pipeline.css)
//   latest(f)              the newest step and how long ago it last moved
;(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const chips = s => (window.Terms ? window.Terms.html(esc(s)) : esc(s))

  // ═══ the filter ═══

  const FILTERS = ['all', 'orchestrated', 'solo']
  const NAMES = { all: 'All', orchestrated: 'Orchestrated', solo: 'Solo' }
  const KEY = 'flows.filter'
  const filter = {
    get() {
      try {
        const v = JSON.parse(localStorage.getItem(KEY))
        return FILTERS.includes(v) ? v : 'all'
      } catch { return 'all' }
    },
    set(v) { try { if (FILTERS.includes(v)) localStorage.setItem(KEY, JSON.stringify(v)) } catch {} },
  }
  const pick = (flows, which) => (flows || []).filter(f => (which === 'solo' ? !!f.solo : which === 'orchestrated' ? !f.solo : true))
  const switchHtml = which =>
    `<div class="fl-filter" role="group" aria-label="Which flows to show">${FILTERS.map(v => `<button type="button" class="fl-filter-b" data-filter="${v}" aria-pressed="${v === which}">${NAMES[v]}</button>`).join('')}</div>`

  // ═══ the card ═══

  const LIVE_SAYS = { working: 'Working now', quiet: 'Working, quiet for five minutes or more', waiting: 'Waiting on you' }
  const MARK = '<span class="fl-chip neutral sl-mark">Solo</span>'
  const count = f => (f.solo?.folded || 0) + (f.nodes || []).length
  const stepsWord = n => `${n} ${n === 1 ? 'step' : 'steps'}`
  /** The live word in effect: what the watcher last saw, and idle once the flow is over. */
  const live = f => (f.status === 'done' || f.status === 'dropped' || !LIVE_SAYS[f.solo?.live] ? 'idle' : f.solo.live)
  function dot(f) {
    const w = live(f)
    return w === 'idle' ? '' : `<i class="sl-dot" data-live="${w}" role="img" aria-label="${LIVE_SAYS[w]}"></i>`
  }
  function latest(f) {
    const n = (f.nodes || []).at(-1)
    if (!n) return ''
    const at = n.solo?.t2 || n.solo?.t
    return `${esc(n.title)}${at ? ` · ${esc(window.Shell.ago(at))}` : ''}`
  }
  const note = f => String((f.output?.story || []).at(-1)?.did || '').trim()

  function card(f, { asking = null } = {}) {
    const B = window.FlowBoard
    const line = note(f)
    const now = latest(f)
    return `<article class="fl-card sl-card" data-open="${esc(f.id)}" tabindex="0">` +
      `<div class="fl-card-top"><span class="fl-card-title">${esc(f.title)}</span>${MARK}</div>` +
      (line ? `<p class="fl-card-story" data-line="${esc(line)}">${chips(B.clip(line))}</p>` : '') +
      (now ? `<p class="sl-now">${dot(f)}${now}</p>` : '') +
      `<p class="sl-who">${esc(f.agent)} · ${stepsWord(count(f))}</p>${B.acts(f, asking)}</article>`
  }

  const small = (f, { asking = null } = {}) => `<article class="fl-small" data-open="${esc(f.id)}" tabindex="0"><span class="fl-card-title">${esc(f.title)}</span>${MARK}` +
    `<span class="small">${esc(f.agent)} · ${stepsWord(count(f))} · ${esc(window.Shell.ago(f.updatedAt))}</span>${window.FlowBoard.acts(f, asking)}</article>`

  const column = (list, opts) => (list.length
    ? `<div class="fl-group sl-group"><h3 class="fl-group-h">Solo <span class="faint">· ${list.length}</span></h3><div class="fl-cards">${list.map(f => card(f, opts)).join('')}</div></div>`
    : '')

  window.FlowSolo = { FILTERS, filter, pick, switchHtml, card, small, column, count, live, dot, latest }
})()
```

- [ ] **Step 4: Write `public/flow-solo.css`**

```css
/* Solo walkthroughs on the Flows page: the board's switch, card and live dot (flow-solo.js), and the opened flow's
   Live tab (flow-live.js). Every colour is a token of styles.css, so both themes follow. */

/* ═══ the switch: All · Orchestrated · Solo, at the left of the board's head row (Show dropped stays at its end) ═══ */
.fl-filter { display: inline-flex; gap: 2px; padding: 2px; margin-right: auto; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface-2); }
.fl-filter-b { border: 1px solid transparent; border-radius: calc(var(--radius) - 2px); background: none; padding: 3px 12px; font-size: 13px; font-weight: 550; color: var(--muted); cursor: pointer; }
.fl-filter-b:hover { color: var(--ink); }
.fl-filter-b[aria-pressed="true"] { background: var(--surface); border-color: var(--line-strong); color: var(--ink); }

/* ═══ the solo card ═══ */
.sl-now { margin: 0; display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 12.5px; color: var(--ink-2); }
.sl-who { margin: 0; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }

/* The live dot: the colours of the Agents diagram's live states (pipeline.css data-live). Working breathes, quiet is
   the same green held steady, waiting is amber. An idle or finished flow draws no dot at all. */
.sl-dot { flex: none; display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--ok); }
.sl-dot[data-live="waiting"] { background: var(--warn); }
.sl-dot[data-live="working"] { animation: sl-live 1.6s ease-in-out infinite; }
@keyframes sl-live { 50% { opacity: 0.35; } }
@media (prefers-reduced-motion: reduce) { .sl-dot[data-live="working"] { animation: none; } }
```

- [ ] **Step 5: Hook the board up**

In `public/flows.js`, in `load`, replace

```js
      const r = await fetch('/api/flows')
```

with

```js
      const r = await fetch('/api/flows?solo=any') // solo walkthroughs too (flow-solo.js): the board's switch picks which show
```

In `renderBoard`, replace

```js
    const { live, done, dropped } = window.FlowBoard.groups(data.flows)
    done.sort(byNewest)
    dropped.sort(byNewest)
    const groups = agentOrder(new Set(live.map(f => f.agent))).map(a => {
      const list = live.filter(f => f.agent === a).sort(byNewest)
      return `<div class="fl-group"><h3 class="fl-group-h">${esc(a)} <span class="faint">· ${list.length}</span></h3><div class="fl-cards">${list.map(card).join('')}</div></div>`
    })
```

with

```js
    const which = window.FlowSolo.filter.get() // All, Orchestrated or Solo
    const { live, done, dropped } = window.FlowBoard.groups(window.FlowSolo.pick(data.flows, which))
    done.sort(byNewest)
    dropped.sort(byNewest)
    const own = live.filter(f => !f.solo) // the agents' columns; solo flows get ONE column after them, whatever their session is called
    const groups = agentOrder(new Set(own.map(f => f.agent))).map(a => {
      const list = own.filter(f => f.agent === a).sort(byNewest)
      return `<div class="fl-group"><h3 class="fl-group-h">${esc(a)} <span class="faint">· ${list.length}</span></h3><div class="fl-cards">${list.map(card).join('')}</div></div>`
    })
    groups.push(window.FlowSolo.column(live.filter(f => f.solo).sort(byNewest), { asking: cardAsking }))
    const tile = f => (f.solo ? window.FlowSolo.small(f, { asking: cardAsking }) : small(f))
```

In the same function, replace

```js
        ${dropped.length ? `<div class="section-head fl-board-head"><button type="button" class="link fl-dropped-t" data-dropped aria-pressed="${showDropped}" title="Show the dropped flows">Show dropped</button></div>` : ''}
```

with

```js
        <div class="section-head fl-board-head">${window.FlowSolo.switchHtml(which)}${dropped.length ? `<button type="button" class="link fl-dropped-t" data-dropped aria-pressed="${showDropped}" title="Show the dropped flows">Show dropped</button>` : ''}</div>
```

and in the two lines under it that draw Done and Dropped, change `done.map(small)` to `done.map(tile)` and `dropped.map(small)` to `dropped.map(tile)`.

In `onBoardClick`, after the line

```js
    if (e.target.closest('[data-dropped]')) { showDropped = !showDropped; return renderBoard() }
```

add

```js
    const pressed = e.target.closest('[data-filter]') // the board's switch: remembered, the head count follows (flows-page.js)
    if (pressed) { window.FlowSolo.filter.set(pressed.dataset.filter); renderBoard(); for (const fn of loaded) fn(data); return void board.querySelector(`[data-filter="${pressed.dataset.filter}"]`)?.focus() }
```

In `public/flows-page.js`, replace

```js
  const flowsOf = d => window.FlowBoard?.shown(d?.flows) || d?.flows || []
  // the cards on the board: every flow still on its way along its route (FlowBoard.groups), a done one at Push too
  const live = d => window.FlowBoard.groups(d?.flows).live
```

with

```js
  // what the board's switch shows (flow-solo.js): All, Orchestrated or Solo; the head's numbers follow it
  const picked = d => (window.FlowSolo ? window.FlowSolo.pick(d?.flows, window.FlowSolo.filter.get()) : d?.flows || [])
  const flowsOf = d => window.FlowBoard?.shown(picked(d)) || picked(d)
  // the cards on the board: every flow still on its way along its route (FlowBoard.groups), a done one at Push too
  const live = d => window.FlowBoard.groups(picked(d)).live
```

and in `paint`, in the status help, after the string that ends `Flows that reached the Output sit below them under Done; dropped ones behind Show dropped.</p>' +`, add the line

```js
      '<p>The switch above the board picks which flows show: <b>All</b>, <b>Orchestrated</b> (the flows your agents write) or <b>Solo</b> (walkthroughs the dashboard writes for a session working alone, with no agent and no route). The number follows it.</p>' +
```

In `public/index.html`, after `<link rel="stylesheet" href="flows.css">` add

```html
<link rel="stylesheet" href="flow-solo.css">
```

and after `<script src="flow-board.js"></script>` add

```html
<script src="flow-solo.js"></script>
```

In `package.json`, in the `checkList` string, put `node --check public/flow-solo.js && ` right before the last entry, `node --check public/glow.js` (the list must keep ending with that entry: `test/glow.test.mjs` pins it).

- [ ] **Step 6: Run the tests and see them pass**

Run: `node --test test/flow-solo-ui.test.mjs`
Expected: 13 tests pass.
Run: `node --test test/flow-board.test.mjs test/flows-ui.test.mjs test/flow-trash.test.mjs test/flows-route.test.mjs`
Expected: all pass. These read `flows.js`, `flows-page.js` and `index.html`; if one pins a line this task changed (for example the old `fetch('/api/flows')` or the old board head), update that assertion to the new line and say so in the report.
Run: `node tools/check.mjs`
Expected: no error.

- [ ] **Step 7: Commit**

```bash
git add public/flow-solo.js public/flow-solo.css public/flows.js public/flows-page.js public/index.html package.json test/flow-solo-ui.test.mjs
git commit -m "Show solo walkthroughs on the Flows board: a filter, a Solo column and a card with a live dot"
```

---

### Task 8: An opened solo flow: the Live tab, the story, and no control that changes it

**Files:**
- Create: `public/flow-live.js`
- Modify: `public/flow-solo.css` (append)
- Modify: `public/flow-tabs.js` (the whole IIFE body, 36 lines)
- Modify: `public/flow-head.js` (the `HELP` text and the `menu` constant in `html`)
- Modify: `public/flows.js` (`buildOpened`, `renderHead`, `renderOpened`, `showView`, `onBoardClick`, `onBoardChange`, `onBoardKey`, `open`)
- Modify: `public/index.html` (one script), `package.json` (`checkList`)
- Modify: `test/copy.test.mjs` (line 112: one pattern)
- Test: `test/flow-solo-ui.test.mjs` (append)

**Interfaces:**
- Consumes: `window.FlowSolo.count(f)`, `.live(f)`, `.dot(f)` (Task 7); `window.Shell.ago(iso)`; `window.Terms.html(escaped)`. A solo flow's nodes: `{ id, type: 'note' | 'step' | 'check', title, status?: 'doing' | 'done', why?, solo: { kind, t, t2 } }`; `f.solo.folded`; `f.output.story[]` of `{ id, who, did, at }`.
- Produces:
  - `window.FlowTabs.tabs(current, f)`, `.step(view, by, f)`, `.fit(view, f, { fresh })`, `.SOLO_VIEWS`; `view.set` ignores `live`. With no `f`, or an `f` without `solo`, `tabs` and `step` answer exactly as before.
  - `window.FlowLive.timeline(f)` and `.storyHtml(f)` (pure, markup), `.fill(root, f)` (the Live tab), `.story(root, f)` (the Output tab of a solo flow).
  - An opened solo flow's box has the class `is-solo`.

- [ ] **Step 1: Write the failing tests**

Append to `test/flow-solo-ui.test.mjs`:

```js

// ═══ an opened solo flow ═══

load(['flow-tabs.js', 'flow-live.js', 'flow-head.js'])
const Tabs = window.FlowTabs
const L = window.FlowLive
const withSolo = extra => soloFlow({ solo: { ...soloFlow().solo, ...extra } })

test('a solo flow has the tabs Live, Output, Status and Process, and no Explain; any other flow is unchanged', () => {
  const names = h => [...h.matchAll(/data-view="(\w+)"/g)].map(m => m[1])
  assert.deepEqual(names(Tabs.tabs('live', soloFlow())), ['live', 'output', 'status', 'process'])
  assert.deepEqual(names(Tabs.tabs('output', plain())), ['output', 'explain', 'status', 'process'])
  assert.deepEqual(names(Tabs.tabs('output')), ['output', 'explain', 'status', 'process'])
  assert.match(Tabs.tabs('live', soloFlow()), /id="flTabLive" aria-controls="flPanelLive" aria-selected="true" tabindex="0" data-view="live">Live</)
})

test('the arrow keys step along the tabs a flow has', () => {
  assert.equal(Tabs.step('live', 1, soloFlow()), 'output')
  assert.equal(Tabs.step('live', -1, soloFlow()), 'process')
  assert.equal(Tabs.step('output', 1, soloFlow()), 'status')
  assert.equal(Tabs.step('output', 1, plain()), 'explain')
  assert.equal(Tabs.step('output', 1), 'explain')
})

test('a solo flow opens on Live and never on Explain; another flow never on Live', () => {
  assert.equal(Tabs.fit('status', soloFlow(), { fresh: true }), 'live')
  assert.equal(Tabs.fit('status', soloFlow()), 'status') // a link to one step, or a tab asked for by name
  assert.equal(Tabs.fit('explain', soloFlow()), 'live')
  assert.equal(Tabs.fit('live', plain()), 'output')
  assert.equal(Tabs.fit('explain', plain(), { fresh: true }), 'explain')
  assert.equal(Tabs.fit('status', undefined, { fresh: true }), 'status')
})

test('Live is never the remembered tab', () => {
  memory.clear()
  Tabs.view.set('status')
  assert.equal(Tabs.view.get(), 'status')
  Tabs.view.set('live')
  assert.equal(Tabs.view.get(), 'status')
})

test('the Live tab is a timeline: each step in order with its note, the step in progress last with the live dot', () => {
  const h = L.timeline(soloFlow())
  assert.deepEqual([...h.matchAll(/data-step="(\w+)"/g)].map(m => m[1]), ['n12', 'n13', 'n14'])
  assert.match(h, /class="sl-step is-doing" data-step="n14"><div class="sl-step-top"><i class="sl-dot" data-live="working"/)
  assert.match(h, /<span class="sl-t">Edited 3 files<\/span><span class="sl-at">\d+m<\/span><\/div><p class="sl-note">Removed both keys from the config\.<\/p>/)
  assert.match(h, /class="sl-step is-ask" data-step="n12"/)
  assert.equal((h.match(/class="sl-dot"/g) || []).length, 2) // the line above the timeline, and the step in progress
})

test('folded steps are said first, as Earlier: N steps', () => {
  const h = L.timeline(soloFlow())
  assert.ok(h.indexOf('Earlier: 11 steps') > 0 && h.indexOf('Earlier: 11 steps') < h.indexOf('data-step="n12"'))
  assert.equal(L.timeline(withSolo({ folded: 0 })).includes('Earlier'), false)
  assert.match(L.timeline(withSolo({ folded: 1 })), /Earlier: 1 step</)
})

test('the line above the timeline says what the session is doing and how many steps there are', () => {
  assert.match(text(L.timeline(soloFlow())), /^Working now · 14 steps/)
  assert.match(text(L.timeline(withSolo({ live: 'quiet' }))), /^Working, quiet for a while · 14 steps/)
  assert.match(text(L.timeline(withSolo({ live: 'waiting' }))), /^Waiting on you · 14 steps/)
  assert.match(text(L.timeline(withSolo({ live: 'idle' }))), /^Nobody is on it now · 14 steps/)
  const done = L.timeline(soloFlow({ status: 'done', nodes: soloFlow().nodes.map(n => (n.status ? { ...n, status: 'done' } : n)) }))
  assert.match(text(done), /^Finished · 14 steps/)
  assert.equal(done.includes('sl-dot'), false)
  assert.equal(done.includes('is-doing'), false)
})

test('a walkthrough with no step yet says so', () => {
  assert.match(text(L.timeline(soloFlow({ nodes: [], solo: { ...soloFlow().solo, folded: 0 } }))), /No steps yet\.$/)
})

test('the Output tab of a solo flow is its story, each note with who said it; or one line when there is none', () => {
  assert.match(text(L.storyHtml(soloFlow())), /^Story Removed both keys from the config\. Solo · \d+m Full suite is green, checking the browser next\. Solo · \d+m$/)
  assert.match(text(L.storyHtml(soloFlow({ output: {} }))), /^No notes yet\./)
})

test('the menu of an opened solo flow has Archive and Delete only', () => {
  const parts = { tickets: () => '', envPill: () => '', statusPill: s => s, statuses: ['open', 'blocked', 'done', 'dropped'] }
  const solo = window.FlowHead.html(soloFlow(), parts).sub
  assert.equal(solo.includes('data-flow-status'), false)
  assert.equal(solo.includes('data-drop'), false)
  assert.match(solo, /data-archive>Archive</)
  assert.match(solo, /data-delete>Delete</)
  const other = window.FlowHead.html(plain(), parts).sub
  assert.match(other, /data-flow-status/)
  assert.match(other, /data-drop/)
})

test('an opened solo flow draws Live, never asks the server to learn words or score it, and locks its controls', () => {
  const flows = read('flows.js')
  const lines = [
    'window.FlowTabs.tabs(view, f)',
    "if (view === 'live') return window.FlowLive.fill($('.fl-live', board), f)",
    "f.solo ? window.FlowLive.story($('.fl-out', board), f) : window.FlowOutput.fill($('.fl-out', board), f)",
    'if (!f.solo) window.Glossary?.autoLearn(f)',
    'if (!f.solo) window.QualityFlow?.fill(',
    'window.FlowTabs.fit(view, flowOf(flowId), { fresh: !as && !nodeId })',
    "classList.toggle('is-solo', !!f.solo)",
    'if (f.solo) return // a solo walkthrough',
  ]
  for (const line of lines) assert.ok(flows.includes(line), line)
  assert.match(read('flow-solo.css'), /\.fl-open\.is-solo :is\(\[data-answer\]/)
  const html = read('index.html')
  const at = name => html.indexOf(`<script src="${name}"></script>`)
  assert.ok(at('flow-solo.js') < at('flow-live.js') && at('flow-live.js') < at('flows.js'))
  assert.ok(JSON.parse(fs.readFileSync(path.join(HERE, '..', 'package.json'), 'utf8')).checkList.includes('node --check public/flow-live.js'))
})
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `node --test test/flow-solo-ui.test.mjs`
Expected: FAIL at the new `load(...)` line, `ENOENT ... public/flow-live.js` (the file's 13 earlier tests do not run until it exists).

- [ ] **Step 3: Rewrite `public/flow-tabs.js`**

Keep the header comment, and add these lines to it, above the `tabs(current)` line:

```js
//   Live     a solo walkthrough only (flow-live.js): what the session did, step by step, as it works. A solo
//            flow's tabs are Live, Output, Status and Process: it has no route and no QA result to Explain.
```

and change its three function lines to

```js
//   tabs(current, f)       the tab buttons of flow `f` (role tab, one in the tab order)
//   step(view, by, f)      the view `by` places along `f`'s tabs, wrapping (the Left and Right keys)
//   fit(view, f, { fresh }) the view to open `f` on: Live for a solo flow opened fresh, never a tab it lacks
//   view.get / set         the remembered choice, localStorage `flows.view` (JSON like
//                          flows.js's other `flows.` keys); anything unreadable is Output; Live is never remembered
```

Replace everything from `;(() => {` to the end of the file with:

```js
;(() => {
  const VIEWS = ['output', 'explain', 'status', 'process']
  const SOLO_VIEWS = ['live', 'output', 'status', 'process']
  const NAMES = { live: 'Live', output: 'Output', explain: 'Explain', status: 'Status', process: 'Process' }
  const KEY = 'flows.view'
  const viewsOf = f => (f?.solo ? SOLO_VIEWS : VIEWS)

  const view = {
    get() {
      try {
        const v = JSON.parse(localStorage.getItem(KEY))
        return VIEWS.includes(v) ? v : 'output'
      } catch { return 'output' }
    },
    // only a tab every flow has is remembered: a solo flow always opens on Live, and no other flow has it
    set(v) { try { if (VIEWS.includes(v)) localStorage.setItem(KEY, JSON.stringify(v)) } catch {} },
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
```

- [ ] **Step 4: Write `public/flow-live.js`**

```js
// An opened solo walkthrough (flows.js draws these into its panels; a flow the dashboard wrote for a session working
// alone, solo-watch.mjs):
//
//   Live     Working now · 14 steps
//            │ Earlier: 11 steps                       the steps folded away (a flow keeps its newest 40)
//            ○ You asked: retire the secrets · 6m
//            ○ Edited 3 files · 4m
//            │   Removed both keys from the config.    the agent's own words, under the step they followed
//            ● Ran tests: passed · 2m                  the step in progress, last, with the live dot
//
//   Output   the story: the notes, newest last. The usual Output blocks (How to test, Cost, Send, Completed) belong
//            to an orchestrated flow, so a solo flow does not draw them.
//
//   timeline(f), storyHtml(f)   PURE: the markup of the two
//   fill(root, f)               the Live tab, redrawn only when it changed; a NEW step scrolls into view, unless the
//                               user has scrolled up from the newest one
//   story(root, f)              the Output tab of a solo flow
;(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const chips = s => (window.Terms ? window.Terms.html(esc(s)) : esc(s))
  // times are said by window.Shell.ago, called in place: only shell.js may define a relative-time helper (test/copy.test.mjs)
  const stepsWord = n => `${n} ${n === 1 ? 'step' : 'steps'}`
  const SAYS = { working: 'Working now', quiet: 'Working, quiet for a while', waiting: 'Waiting on you' }

  /** The line above the timeline: what the session is doing now, and how much there is. */
  function summary(f) {
    const S = window.FlowSolo
    const word = f.status === 'done' ? 'Finished' : SAYS[S.live(f)] || 'Nobody is on it now'
    return `<p class="sl-sum">${S.dot(f)}<span>${word}</span><span class="faint">· ${stepsWord(S.count(f))}</span></p>`
  }

  function step(f, n, isLast) {
    const doing = isLast && n.status === 'doing'
    const at = n.solo?.t2 || n.solo?.t
    return `<li class="sl-step${n.type === 'note' ? ' is-ask' : ''}${doing ? ' is-doing' : ''}" data-step="${esc(n.id)}">` +
      `<div class="sl-step-top">${doing ? window.FlowSolo.dot(f) : ''}<span class="sl-t">${esc(n.title)}</span>${at ? `<span class="sl-at">${esc(window.Shell.ago(at))}</span>` : ''}</div>` +
      `${n.why ? `<p class="sl-note">${chips(n.why)}</p>` : ''}</li>`
  }

  function timeline(f) {
    const nodes = f.nodes || []
    const folded = f.solo?.folded || 0
    if (!nodes.length && !folded) return `${summary(f)}<p class="small faint sl-none">No steps yet.</p>`
    const earlier = folded ? `<li class="sl-earlier">Earlier: ${stepsWord(folded)}</li>` : ''
    return `${summary(f)}<ol class="sl-line" aria-label="What the session did, oldest first">${earlier}${nodes.map((n, i) => step(f, n, i === nodes.length - 1)).join('')}</ol>`
  }

  function storyHtml(f) {
    const lines = f.output?.story || []
    if (!lines.length) return '<p class="small faint sl-none">No notes yet. The story is made from what the agent says in its own words while it works.</p>'
    return `<section class="sl-story"><h3 class="ob-h">Story</h3><ol class="sl-story-list">${lines
      .map(l => `<li><span class="sl-note">${chips(l.did)}</span><span class="sl-at">${esc(l.who)}${l.at ? ` · ${esc(window.Shell.ago(l.at))}` : ''}</span></li>`)
      .join('')}</ol></section>`
  }

  const drawn = new WeakMap() // root -> { html, sig } last drawn
  /** Changes when a step was added or the newest one was renamed, not when only an age (`2m`) moved on. */
  const sigOf = f => [f.id, f.solo?.seq, (f.nodes || []).length, (f.nodes || []).at(-1)?.title].join('|')
  /** True when the newest step is on screen: the user has not scrolled up from it. */
  function atEnd(root) {
    const last = root.querySelector('.sl-step:last-child')
    if (!last) return true
    const r = last.getBoundingClientRect()
    return r.top < (root.ownerDocument.defaultView?.innerHeight || 0) && r.bottom > 0
  }

  function fill(root, f) {
    if (!root) return
    const html = timeline(f)
    const prev = drawn.get(root)
    if (prev?.html === html) return
    const sig = sigOf(f)
    const follow = !!prev && prev.sig !== sig && atEnd(root) // a new step, and the user was looking at the newest one
    root.innerHTML = html
    drawn.set(root, { html, sig })
    if (follow) root.querySelector('.sl-step:last-child')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  function story(root, f) {
    if (!root) return
    const html = storyHtml(f)
    if (drawn.get(root)?.html === html) return
    root.innerHTML = html
    drawn.set(root, { html, sig: '' })
  }

  window.FlowLive = { timeline, storyHtml, fill, story }
})()
```

- [ ] **Step 5: Append the styles to `public/flow-solo.css`**

```css

/* ═══ the opened solo flow: the Live tab and the story (flow-live.js) ═══ */
.sl-sum { display: flex; align-items: center; gap: 6px; margin: 0 0 12px; font-size: 13px; color: var(--ink); }
.sl-line { list-style: none; margin: 0; padding: 0 0 0 14px; border-left: 2px solid var(--line-strong); display: grid; gap: 12px; }
.sl-step { position: relative; min-width: 0; }
/* the mark of a step on the line: hollow, and green-edged for the one in progress */
.sl-step::before { content: ""; position: absolute; left: -20px; top: 6px; width: 10px; height: 10px; box-sizing: border-box; border-radius: 50%; background: var(--surface); border: 2px solid var(--line-strong); }
.sl-step.is-doing::before { border-color: var(--ok); }
.sl-step.is-ask .sl-t { font-weight: 600; }
.sl-step-top { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.sl-step-top .sl-dot { align-self: center; }
.sl-t { min-width: 0; overflow-wrap: anywhere; color: var(--ink); }
.sl-at { flex: none; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
.sl-note { margin: 2px 0 0; font-size: 13px; color: var(--ink-2); overflow-wrap: anywhere; }
.sl-earlier { font-size: 12px; color: var(--muted); }
.sl-none { margin: 0; }
.sl-story-list { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 10px; }
.sl-story-list li { display: grid; gap: 2px; }
.sl-story-list .sl-note { margin: 0; color: var(--ink); }

/* A solo flow is the dashboard's to write. Every control that would change it is hidden; the handlers in flows.js
   refuse them too, and the server answers 409. Archive and Delete stay, in the ⋯ menu (flow-head.js). */
.fl-open.is-solo :is([data-answer], [data-reopen], [data-retry], [data-node-status], [data-verify], [data-sb-request], [data-sb-form], form[data-text], [data-note],
  [data-hand-ask], [data-hand-done], [data-send-open], [data-send-go], [data-send-pin], [data-qa-retry], [data-ask-chat]) { display: none !important; }
```

- [ ] **Step 6: Take the status select and Drop out of a solo flow's menu**

In `public/flow-head.js`, in `html`, replace

```js
    const menu = `<details class="fl-more"${asking || refused ? ' open' : ''}><summary aria-label="Flow actions" title="Flow actions">⋯</summary><div class="fl-more-menu">
        <label class="small">Flow <select data-flow-status aria-label="Flow status">${statuses.map(s => `<option ${s === f.status ? 'selected' : ''}>${s}</option>`).join('')}</select></label>${said}
        ${f.status !== 'dropped' ? '<button type="button" class="link" data-drop>Drop</button>' : ''}
        <button type="button" class="link" data-archive>${f.archivedAt ? 'Unarchive' : 'Archive'}</button>${del}</div></details>`
```

with

```js
    // a solo walkthrough (flow-solo.js) is the dashboard's to write: its menu has Archive and Delete only
    const own = f.solo ? '' : `<label class="small">Flow <select data-flow-status aria-label="Flow status">${statuses.map(s => `<option ${s === f.status ? 'selected' : ''}>${s}</option>`).join('')}</select></label>${said}
        ${f.status !== 'dropped' ? '<button type="button" class="link" data-drop>Drop</button>' : ''}`
    const menu = `<details class="fl-more"${asking || refused ? ' open' : ''}><summary aria-label="Flow actions" title="Flow actions">⋯</summary><div class="fl-more-menu">
        ${own}
        <button type="button" class="link" data-archive>${f.archivedAt ? 'Unarchive' : 'Archive'}</button>${del}</div></details>`
```

For a flow without `solo` the markup is character for character what it was.

In `HELP`, after the line that starts `'<p><b>Explain</b> walks through the flow one slide at a time`, add:

```js
    '<p><b>Live</b> (a solo walkthrough only) is what the session did, step by step, as it works: the newest step is last, with the agent\'s own words under the step they followed.</p>' +
```

- [ ] **Step 7: Hook the opened flow up in `public/flows.js`**

(a) `buildOpened` takes the flow. Change `function buildOpened() {` to `function buildOpened(f) {` (and in `test/copy.test.mjs`, which reads that function out of the source, change `/function buildOpened\(\) \{[\s\S]*?FlowZoom\.attach/` to `/function buildOpened\(f\) \{[\s\S]*?FlowZoom\.attach/`), change `${window.FlowTabs.tabs(view)}` to `${window.FlowTabs.tabs(view, f)}`, and after the line

```js
        <div class="fl-quality" hidden></div>
```

add

```js
        ${f.solo ? '<div class="fl-live" id="flPanelLive" role="tabpanel" aria-labelledby="flTabLive"></div>' : ''}
```

(b) In `renderOpened`, change `buildOpened();` to `buildOpened(f);` and replace

```js
    window.QualityFlow?.fill($('.fl-quality', board), f) // the risk label, the self-check, the second opinion (quality-flow.js)
    window.Glossary?.autoLearn(f) // its unknown marked words, once (glossary-store.js)
    // Only the shown view draws: a hidden chart would fit to a 0 px width. Output and Status gate their own redraw.
    if (view === 'output') return window.FlowOutput.fill($('.fl-out', board), f)
```

with

```js
    // never for a solo walkthrough: both ask the server about the flow, and learning words is a model turn
    if (!f.solo) window.QualityFlow?.fill($('.fl-quality', board), f) // the risk label, the self-check, the second opinion (quality-flow.js)
    if (!f.solo) window.Glossary?.autoLearn(f) // its unknown marked words, once (glossary-store.js)
    // Only the shown view draws: a hidden chart would fit to a 0 px width. Output and Status gate their own redraw.
    if (view === 'live') return window.FlowLive.fill($('.fl-live', board), f) // a solo flow's walkthrough (flow-live.js)
    if (view === 'output') return f.solo ? window.FlowLive.story($('.fl-out', board), f) : window.FlowOutput.fill($('.fl-out', board), f)
```

(c) In `renderHead`, after the line `$('.fl-open', board).dataset.flow = f.id // where a word card finds its flow (term-card.js)`, add

```js
    $('.fl-open', board).classList.toggle('is-solo', !!f.solo) // the dashboard's own flow: its change controls are hidden (flow-solo.css)
```

(d) In `showView`, after the line `$('.fl-stat', board).hidden = view !== 'status'`, add

```js
    if ($('.fl-live', board)) $('.fl-live', board).hidden = view !== 'live' // a solo flow only
```

(e) In `onBoardClick`, after the line that starts `if (readonly(f) && e.target.closest('[data-drop], [data-archive], [data-delete],`, add

```js
    // a solo walkthrough is the dashboard's to write: Archive and Delete work, nothing else that would change it
    if (f.solo && e.target.closest('[data-drop], [data-answer], [data-reopen], [data-retry], [data-ask-chat]')) return
```

(f) In `onBoardChange`, right after the line `if (!f || readonly(f)) return` (leave that line as it is: `test/archive-page.test.mjs` pins it), add

```js
    if (f.solo) return // a solo walkthrough is the dashboard's to write: no status, tick or verify change
```

(g) In `onBoardKey`, change `window.FlowTabs.step(view, e.key === 'ArrowRight' ? 1 : -1)` to `window.FlowTabs.step(view, e.key === 'ArrowRight' ? 1 : -1, flowOf(opened?.id))`.

(h) In `open`, right before its `render()` line (after the `if (!flowOf(flowId)) { ... }` block), add

```js
    view = window.FlowTabs.fit(view, flowOf(flowId), { fresh: !as && !nodeId }) // a solo flow opens on Live, and has no Explain
```

In `public/index.html`, after `<script src="flow-solo.js"></script>` add

```html
<script src="flow-live.js"></script>
```

In `package.json`, in the `checkList` string, put `node --check public/flow-live.js && ` right before the last entry, `node --check public/glow.js` (the list must keep ending with that entry: `test/glow.test.mjs` pins it).

- [ ] **Step 8: Run the tests and see them pass**

Run: `node --test test/flow-solo-ui.test.mjs`
Expected: 24 tests pass.
Run: `node --test test/flow*.test.mjs test/flows*.test.mjs test/copy.test.mjs test/ask-why.test.mjs test/senior-page.test.mjs test/archive-page.test.mjs`
Expected: all pass (these are the files that read `flow-tabs.js`, `flow-head.js` or `flows.js`). If another one pins a line this task changed, update that assertion to the new line and say so in the report; do not change what it checks.
Run: `node tools/check.mjs`
Expected: no error.

- [ ] **Step 9: Commit**

```bash
git add public/flow-live.js public/flow-solo.css public/flow-tabs.js public/flow-head.js public/flows.js public/index.html package.json test/flow-solo-ui.test.mjs test/copy.test.mjs
git commit -m "Open a solo walkthrough on a Live tab, with its story as the Output and no control that changes it"
```

---

### Task 9: The Walkthrough link on a solo session's card

**Files:**
- Modify: `public/agent-cards.js` (add `walkLink` and `tile` above `card`'s users; the full card's `.ac-links` line; `renderCompact`; the export)
- Modify: `public/agent-cards.css` (append)
- Test: `test/agent-cards.test.mjs` (append)

**Interfaces:**
- Consumes: `a.walkthrough` on a status record (Task 6): a flow id or `null`. `#/flows?flow=<id>` opens that flow (`flows-page.js openFromQuery`), on Live because it is solo (Task 8).
- Produces: `window.AgentCards.walkLink(a)` and `.tile(a)`.

- [ ] **Step 1: Write the failing tests**

Append to `test/agent-cards.test.mjs`:

```js

test('a session with a walkthrough links to it: on the full card, and under the compact tile, never inside it', () => {
  const a = agent({ coding: false, walkthrough: 'solo-flin-289' })
  assert.match(card(a), /<a class="link ac-walk" href="#\/flows\?flow=solo-flin-289"[^>]*>Walkthrough<\/a>/)
  const t = ctx.window.AgentCards.tile(a)
  assert.match(t, /^<div class="ac-cell"><div class="ac-tile" role="button"/)
  assert.match(t, /<\/div><a class="link ac-walk" href="#\/flows\?flow=solo-flin-289"[^>]*>Walkthrough<\/a><\/div>$/)
  assert.equal(card(a, { compact: true }).includes('ac-walk'), false) // the tile is one button: no link inside it
})

test('a session with no walkthrough has no link, and its tile is what it was', () => {
  const a = agent({ walkthrough: null })
  assert.equal(card(a).includes('ac-walk'), false)
  const t = ctx.window.AgentCards.tile(a)
  assert.match(t, /^<div class="ac-tile" role="button" tabindex="0" data-session="s-1" aria-label="Agent 1\. Open to watch it work\.">/)
  assert.equal(t.includes('ac-walk'), false)
  assert.equal(t.includes('ac-cell'), false)
})

test('the walkthrough id is encoded into the link', () => {
  assert.match(ctx.window.AgentCards.walkLink({ walkthrough: 'solo a&b' }), /href="#\/flows\?flow=solo%20a%26b"/)
  assert.equal(ctx.window.AgentCards.walkLink({}), '')
})
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `node --test test/agent-cards.test.mjs`
Expected: the 3 new tests FAIL: no `ac-walk` in the card, and `AgentCards.tile is not a function`.

- [ ] **Step 3: Implement**

In `public/agent-cards.js`, right above `function card(a, { compact = false, worktrees = [] } = {}) {`, add:

```js
  /** A solo session's way into its walkthrough (the server's `walkthrough`, solo-watch.mjs): a link to that flow, or ''. */
  const walkLink = a => (a.walkthrough ? `<a class="link ac-walk" href="#/flows?flow=${encodeURIComponent(a.walkthrough)}" title="The walkthrough of the task this session is on">Walkthrough</a>` : '')
```

In `card`, in the full form, replace

```js
      <div class="ac-links"><button type="button" class="link ac-report" data-report="${esc(a.sessionId)}" data-label="${esc(a.label)}" title="What it did, from its transcript">Progress report</button></div>
```

with

```js
      <div class="ac-links"><button type="button" class="link ac-report" data-report="${esc(a.sessionId)}" data-label="${esc(a.label)}" title="What it did, from its transcript">Progress report</button>${walkLink(a)}</div>
```

Right above `function renderCompact(box, data) {`, add:

```js
  /**
   * One compact tile. A solo session's Walkthrough link goes UNDER the tile, in a cell that holds both: the tile is
   * one button (a click anywhere on it opens the live view), and a link inside a button is not reachable.
   */
  function tile(a) {
    const { esc } = window.UI
    const t = `<div class="ac-tile" role="button" tabindex="0" data-session="${esc(a.sessionId)}" aria-label="${esc(a.label)}. Open to watch it work.">${card(a, { compact: true })}</div>`
    return a.walkthrough ? `<div class="ac-cell">${t}${walkLink(a)}</div>` : t
  }
```

In `renderCompact`, replace

```js
    const { esc } = window.UI
    const html = list.length
      ? list
          .map(a => `<div class="ac-tile" role="button" tabindex="0" data-session="${esc(a.sessionId)}" aria-label="${esc(a.label)}. Open to watch it work.">${card(a, { compact: true })}</div>`)
          .join('')
      : '<div class="empty">No agents running.</div>'
```

with

```js
    const html = list.length ? list.map(tile).join('') : '<div class="empty">No agents running.</div>'
```

The click handler above it needs no change: it opens the agent only for a press inside `[data-session]`, and the link sits beside the tile.

In the `window.AgentCards = {` object at the end of the file, add `walkLink,` and `tile,` after `card,`.

Append to `public/agent-cards.css`:

```css

/* A solo session's tile with its Walkthrough link under it (agent-cards.js tile). The link is beside the tile, not
   inside it: the tile is one button. */
.ac-cell { display: grid; gap: 4px; align-content: start; min-width: 0; }
.ac-walk { justify-self: start; padding: 0 2px; font-size: 12px; }
```

- [ ] **Step 4: Run the tests and see them pass**

Run: `node --test test/agent-cards.test.mjs`
Expected: 18 tests pass (the 15 before and these 3).
Run: `node tools/check.mjs`
Expected: no error.

- [ ] **Step 5: Commit**

```bash
git add public/agent-cards.js public/agent-cards.css test/agent-cards.test.mjs
git commit -m "Link a solo session card on Home to its walkthrough"
```

---

### Task 10: The README, the whole suite, and a real run

The README step can go to a subagent. The real run is done by the main session, in a browser.

**Files:**
- Modify: `README.md` (`### Home (#/home)`, `### Flows (#/flows)`, `## What costs money`, `## Where the data comes from`)

- [ ] **Step 1: Describe the feature in the README**

In `### Home (#/home)`, at the end of the paragraph that starts `Zones, top to bottom:`, add this sentence:

```markdown
A session working alone that has a solo walkthrough (Flows, below) shows a **Walkthrough** link under its card, to the flow of the task it is on now.
```

At the end of `### Flows (#/flows)`, right above the heading `### Archive, Delete and the flow archive (#/archive)`, add:

```markdown
#### Solo walkthroughs

A session that works alone (not the coordinator, not one of your coding agents, not a run the dashboard started
itself) writes no flow. The dashboard writes one for it: a **solo walkthrough** per ticket or task, built from what
the session does and what it says in its own words. No model is called for this.

- **On the board.** The switch at the top picks **All**, **Orchestrated** or **Solo** (remembered in the browser;
  the number in the page head follows it). Solo walkthroughs sit in one **Solo** column after the agents' columns.
  A card shows the title, the **Solo** mark, the newest note, a live dot with the latest step (green and breathing
  while the session works, steady green once it has been quiet for five minutes, amber when it waits on you, none
  when idle), and who, with how many steps. It has no route and no progress bar.
- **Opened.** The tabs are **Live**, Output, Status and Process. Live is the walkthrough, the newest step last, and
  the tab it opens on; a new step scrolls into view unless you scrolled up. A walkthrough keeps its newest 40 steps
  and counts the older ones as `Earlier: N steps`. Output is the story from the notes. There is no Explain tab: a
  walkthrough has no route and no QA result.
- **Finishing.** A walkthrough is done when no session is working on the task and either its last commit has
  landed, or 30 minutes passed with nothing new. New work on the task opens it again. A session waiting on you
  keeps it open.
- **What you can do.** Archive and Delete, as on any flow. Nothing else changes a walkthrough: the dashboard is its
  only writer, the `flow` commands refuse one, and the page offers no status, Drop, answer or verify for one. A
  deleted walkthrough is not written again while it waits in the flow archive.
- **How live it is.** The dashboard looks every 20 seconds and the page reads every 15, so a step can show up to
  about half a minute after it happens. A step for a long call, such as a test run, shows when the call finishes.

The watcher is `solo-watch.mjs` (the timer and the file writes) around `solo-flow.mjs` (the rules). A walkthrough is
an ordinary flow file with a `solo` field, `data/flows/solo-*.json`; `data/solo-read.json` keeps how far each
session was read, so a deleted walkthrough is never rebuilt from what was already read.
```

In `## What costs money`, the first paragraph starts `Reading git and transcripts is free, and so are the Subagents page and the stop check (they read transcripts and ask `gh` for pull request states).` Right after that sentence, in the same paragraph, add:

```markdown
Solo walkthroughs are free too: they are made from the session transcripts the dashboard already reads, with no model call, on the server or on the page.
```

In `## Where the data comes from`, add this row to the table, after the row that starts `| Flows, asks, evidence |`:

```markdown
| Solo walkthroughs | the same session registry and transcripts as the agent cards, read by `solo-watch.mjs`; kept as `data/flows/solo-*.json`, with `data/solo-read.json` for how far each session was read | every 20 seconds on the server; the page polls every 15 s |
```

- [ ] **Step 2: Run everything**

Run: `node tools/check.mjs`
Expected: no error; the file count is 3 more than before this plan (`solo-watch.mjs`, `public/flow-solo.js`, `public/flow-live.js`).
Run: `node --test test/*.test.mjs`
Expected: every test passes.

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "Describe solo walkthroughs in the README"
```

- [ ] **Step 4: A real run (the main session, in a browser, light and dark)**

The main dashboard keeps running: do not stop it. This run uses the worktree's own server, port and data folder.

1. In the worktree's git-ignored `config.json`, set `port` to `4318` (the main dashboard is on 4317) and keep the rest. A second server must not spend money on its own: before starting, set `refreshMinutes` to `0` on every collection in this `config.json` that has one above 0 (a timed ticket refresh is one model turn each time, `factory.mjs startAutoRefresh`), and check that `insight.notifyMaster` is not `urgent`. Write down each value changed, to put it back in step 13.
2. Start `node server.mjs` from the worktree, in the background. Note its process id: it is the only process this run may stop.
3. Open `http://127.0.0.1:<port>/#/flows`. Within about 40 seconds a **Solo** column shows a card for each task a solo session of the watched project worked on in the last 24 hours. Check the card against the spec drawing: title, Solo mark, newest note, live dot and latest step, who and step count, Archive and Delete; no route strip, no progress bar.
4. Press **Orchestrated**, **Solo**, **All**: the board and the number in the page head follow; reload, the choice is remembered.
5. Open a walkthrough: it opens on **Live**; the tabs are Live, Output, Status, Process, with no Explain; the ⋯ menu holds Archive and Delete only; Status shows the steps with no control that changes one.
6. In a solo session of the watched project, do one more step (an edit). Within about 40 seconds the card's latest step and the Live timeline show it, the timeline scrolled to it.
7. A solo session that has been idle for more than 30 minutes: its walkthrough is under **Done**, with no dot.
8. Archive one walkthrough and find it in the flow archive; delete an open one (the question names a session, not an agent), wait a minute, confirm it has not come back, then restore it.
9. On `#/home`, the solo session's card has a **Walkthrough** link under it (the status is cached for up to 45 seconds); it opens that flow on Live.
10. Switch the theme and repeat steps 3 and 5 by eye: the switch, the card, the dot and the timeline read well in both.
11. In the worktree's `data/` folder, `flows/` holds only `solo-*.json` files, none for the coordinator or a coding agent. The server's output has no line that starts with `solo:`.
12. List the entries of the session registry (`~/.claude/sessions/*.json` and the folders in `claudeDirs`: the `name`, `entrypoint` and `kind` fields only; never open a `.key` file). Write down whether any entry was a headless run. This is Decision 1's open question, and what was seen goes in the pull request's known gaps.
13. Stop the server started in step 2, by its process id, and put `port` and every value changed in step 1 back in `config.json`.

Take a screenshot of the board and of an opened walkthrough in each theme for the pull request.

---

## Self-Review

**Spec coverage** (`docs/superpowers/specs/2026-12-18-solo-walkthrough-design.md`):

| Spec | Where |
| --- | --- |
| 1, which sessions are solo; "to verify in the plan": the dashboard's own runs | Task 4 (`own`), Decision 1, Task 10 step 4.12 |
| 3, read once, steps added only past `readTo` | Part 1; Task 1 keeps it true after a delete |
| 3, finishing: landed or 30 minutes | Part 1 (`advance`); Tasks 3 and 4 give it the landed check (Decision 4) |
| 4, one timer, every 20 seconds, skips a pass while one runs | Task 4 (`tick`, `start`), Task 6 (`soloWatch.start()`) |
| 4, reuses the cached transcript scans | Task 6 (`scan` calls `scanTranscript`) |
| 4, writes a file only on change | Task 4 (the test `a pass with nothing new writes no file`) |
| 4, a try per session, an error logged once | Task 4 (`gather`, `say`) |
| 4, checks the trash before creating | Task 4 (`trashed: { has: isTrashed }`), Tasks 1 and 3 (read points, Decision 2) |
| 4, archived stays archived | Task 4 (the synchronous `store`, and its test) |
| 2, never overwrite an ordinary flow at a `solo-` id | Task 4 (`taken`) |
| 2, only the Flows route asks for solo flows | Task 5 (`?solo=`), the guard test from Part 1 |
| 2, the user may archive, restore and delete | Task 5 (and the 409 for the rest, Decision 9) |
| 5, the filter, remembered, the head count follows | Task 7 |
| 5, the card | Task 7 |
| 5, grouped by status; one Solo column after the agents' | Task 5 (no route), Task 7 |
| 5, an opened solo flow: Live, Output, Status, Process; Explain hidden | Task 8 |
| 5, the Walkthrough link on Home | Tasks 6 and 9 |
| 7, tests: the page, a real run | Tasks 7 to 10 |
| 7, `node tools/check.mjs`, new files on `checkList` | Tasks 3, 7, 8 and 10 |
| 6, not in this build | nothing here builds it |

**Part 1's hand-off** ("What Part 2 picks up"): strip `derived` (Task 4, `store`); the live words (Tasks 3 and 4); a cheap `ctx.landed` (Task 4, Decision 5); never overwrite a flow that is not solo (Task 4); the read points of trashed flows (Tasks 1, 3 and 4, Decision 2); the cost of a pass (Decision 6); the two limits of reading once (Decision 7).

**Names used across tasks:** `advance({ ..., readPoints })` (Tasks 1 and 4); `treeKeys(worktrees)` (Tasks 2 and 4); `makeSoloWatch(deps)` returning `{ tick, start, walkthroughOf }` (Tasks 4 and 6); `a.walkthrough` (Tasks 6 and 9); `GET /api/flows?solo=any` (Tasks 5 and 7); `window.FlowSolo.{ filter, pick, switchHtml, card, small, column, count, live, dot, latest }` (Tasks 7 and 8); `window.FlowTabs.{ tabs, step, fit }` with a flow as the last argument (Task 8); `window.FlowLive.{ timeline, storyHtml, fill, story }` (Task 8); the class `is-solo` (Task 8); `window.AgentCards.{ walkLink, tile }` (Task 9).

**Dry run (2026-12-22):** every code block of Tasks 1 to 9 was applied, as written, to a scratch copy of `main` at d270e04, and the whole suite passed there (4282 tests; `node tools/check.mjs`, 360 files). Three existing tests pin lines this plan goes near, and the tasks already allow for each: `test/glow.test.mjs` (the check list must end with `glow.js`), `test/copy.test.mjs` (no relative-time helper outside `shell.js`; the `buildOpened` pattern) and `test/archive-page.test.mjs` (the `readonly` line in `onBoardChange`). The two header comments (Tasks 5 and 8) and the README (Task 10) were not part of the dry run, and neither was the real run in a browser.

**Not in this plan:** richer flow output (pages an agent writes, shown inside a flow in a locked frame). That is the next project and gets its own design.
