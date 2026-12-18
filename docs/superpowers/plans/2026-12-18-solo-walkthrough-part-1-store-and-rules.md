# Solo Walkthroughs, Part 1 (store and rules): Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the flow store able to hold solo flows safely, and build the pure rules that turn a solo session's transcript events into flows. Nothing the user can see changes in this part.

**Architecture:** A solo flow is an ordinary flow file with a `solo` field. `listFlows` skips solo flows unless asked, so no orchestration reader sees one. The task-keying code moves out of `flow.mjs` into `flow-keys.mjs` so the Flow view and the new pure module `solo-flow.mjs` share it. `solo-flow.mjs` takes sessions, their events and the stored solo flows, and returns the flows to write.

**Tech Stack:** Node 20+ ESM, no dependencies, `node --test`. Browser files are not touched in this part.

**Spec:** `docs/superpowers/specs/2026-12-18-solo-walkthrough-design.md`

**Part 2 (not in this plan):** the watcher wiring in the server (`solo-watch.mjs`), the Flows page (filter, card, Live tab) and the Home link. Part 2 gets its own plan. Parts 1 and 2 are the spec's build order: Part 1 is slices 1 to 3, Part 2 is slices 4 and 5.

## Global Constraints

- Only the dashboard's watcher writes a solo flow. Every `flow` CLI command that names a solo flow refuses it.
- `listFlows` skips solo flows by default. Only the files in the guard test's allow list may pass `solo`.
- No model call anywhere in this feature.
- A solo flow stores step titles, times, file paths and the agent's own one-line updates. It never stores command output or file contents.
- A flow keeps its newest 40 steps (`SOLO.maxSteps`). A finished flow needs 30 minutes with nothing new (`SOLO.idleMs`). New flows come only from events in the last 24 hours (`SOLO.firstStartMs`).
- A tool call is in a transcript before its result is. A pass does not read past a call that is still running; a call with no result after 15 minutes (`SOLO.pendingMs`) is read as it stands. (Added before Task 6 was built, see the spec, "Adding, never rebuilding".)
- Every new source file goes on `checkList` in `package.json` (`node --check <file>`), or `node tools/check.mjs` does not cover it.
- The repo's working tree uses CRLF line endings. Keep a file's existing line endings when editing it.
- Commits: the repo's git user is the sole author. No co-author line and no tool attribution. No double quote and no apostrophe in a commit message.
- The worktree needs the git-ignored `config.json`: copy it from the main checkout before running tests (`cp ../../config.json config.json` from `.worktrees/solo-walkthrough`). Without it most test files fail with `config.json is missing`.

## File Structure

| File | Responsibility |
| --- | --- |
| `flows.mjs` (modify) | `validateSolo`, the `solo` option on `listFlows`, no Since note for a solo flow |
| `tools/flow-cli.mjs` (modify) | one guard: every command on a solo flow is refused |
| `flow-keys.mjs` (create) | which task an event belongs to, and what kind of step it is (moved from `flow.mjs`) |
| `flow.mjs` (modify) | imports the moved functions; behaviour unchanged |
| `solo-flow.mjs` (create) | the pure rules: who is solo, flow ids, steps, notes, fold, finish, `advance` |
| `test/flows-solo.test.mjs` (create) | the store rule and the guard |
| `test/flow-keys.test.mjs` (create) | the keying behaviour, pinned before and after the move |
| `test/solo-flow.test.mjs` (create) | the pure rules |

---

### Task 1: The store accepts solo flows and keeps them out of the default list

**Files:**
- Modify: `flows.mjs` (`validateFlow` near line 186, `listFlows` near line 359, `writeFlow` near line 459)
- Test: `test/flows-solo.test.mjs`

**Interfaces:**
- Produces: `SOLO_LIVE` (exported from `flows.mjs`): `['working', 'quiet', 'waiting', 'idle']`.
- Produces: `listFlows({ solo })`: left out skips solo flows, `true` lists only them, `'any'` lists both.
- Produces: a flow's `solo` field, validated: `{ task: text, sessions: { [id]: { readTo: ISO time } }, lastAt: ISO time, folded: whole number >= 0, seq: whole number >= 0, live: one of SOLO_LIVE }`.

- [ ] **Step 1: Write the failing test**

Create `test/flows-solo.test.mjs`:

```js
// Tests for the solo half of flows.mjs: a flow with a `solo` field is one the dashboard's watcher wrote for a
// session working alone (solo-flow.mjs). The store validates the field, listFlows skips such a flow unless asked
// (so no orchestration reader ever sees one), and a solo flow's status change is not noted for Home.
// FACTORY_DATA_DIR points at a fresh temp folder BEFORE the import.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.dirname(HERE)
process.env.FACTORY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'flows-solo-test-'))
const F = await import('../flows.mjs')
const { readFlowsPrev } = await import('../since-store.mjs')
after(() => fs.rmSync(F.DATA_DIR, { recursive: true, force: true }))

const T = '2026-12-18T07:00:00.000Z'
const soloField = (extra = {}) => ({ task: 'FLIN-1', sessions: { 's-1': { readTo: T } }, lastAt: T, folded: 0, seq: 1, live: 'working', ...extra })
const flow = (id, extra = {}) => ({
  id, title: 'A task', agent: 'Solo', tickets: [], status: 'open', why: '', createdAt: T, updatedAt: T,
  nodes: [{ id: 'n1', type: 'step', title: 'Explored', status: 'doing' }], ...extra,
})

test('a good solo field is valid', () => {
  assert.deepEqual(F.validateFlow(flow('solo-a', { solo: soloField() })), [])
})

test('each bad part of a solo field is named', () => {
  const bad = extra => F.validateFlow(flow('solo-a', { solo: soloField(extra) })).join('\n')
  assert.match(bad({ task: '' }), /solo\.task must be non-empty text/)
  assert.match(bad({ sessions: [] }), /solo\.sessions must be a JSON object/)
  assert.match(bad({ sessions: { 's-1': { readTo: 'soon' } } }), /solo\.sessions\.s-1\.readTo must be a time/)
  assert.match(bad({ lastAt: 5 }), /solo\.lastAt must be a time/)
  assert.match(bad({ folded: -1 }), /solo\.folded must be a whole number, 0 or more/)
  assert.match(bad({ seq: 1.5 }), /solo\.seq must be a whole number, 0 or more/)
  assert.match(bad({ live: 'busy' }), /solo\.live must be one of working, quiet, waiting, idle/)
  assert.match(F.validateFlow(flow('solo-a', { solo: 'yes' })).join('\n'), /solo must be a JSON object/)
})

test('listFlows skips solo flows by default, lists only them with solo: true, and both with any', () => {
  F.writeFlow(flow('orchestrated-one'))
  F.writeFlow(flow('solo-one', { solo: soloField() }))
  const ids = opts => F.listFlows(opts).flows.map(f => f.id).sort()
  assert.deepEqual(ids(), ['orchestrated-one'])
  assert.deepEqual(ids({ solo: true }), ['solo-one'])
  assert.deepEqual(ids({ solo: 'any' }), ['orchestrated-one', 'solo-one'])
})

test('an archived solo flow follows both filters', () => {
  F.writeFlow(flow('solo-put-away', { solo: soloField(), archivedAt: T }))
  const ids = opts => F.listFlows(opts).flows.map(f => f.id).sort()
  assert.deepEqual(ids({ archived: true }), [])
  assert.deepEqual(ids({ archived: true, solo: true }), ['solo-put-away'])
})

test('a solo flow that changes status is not noted for the Since you were away card', () => {
  F.writeFlow(flow('solo-two', { solo: soloField() }))
  F.writeFlow(flow('solo-two', { solo: soloField(), status: 'done' }))
  assert.equal(Object.hasOwn(readFlowsPrev(), 'solo-two'), false)
  F.writeFlow(flow('orchestrated-two'))
  F.writeFlow(flow('orchestrated-two', { status: 'done' }))
  assert.equal(Object.hasOwn(readFlowsPrev(), 'orchestrated-two'), true)
})

test('GUARD: only the allow list asks listFlows for solo flows', () => {
  // ⚠️ About 50 modules read the flow store. One that asks for solo flows would treat a session working alone as
  // orchestration work (a box on the Agents diagram, a QA round, a model call per flow). Add a file here only when
  // it is a page or route that SHOWS solo flows, or the watcher that writes them.
  const ALLOWED = new Set(['solo-watch.mjs', 'factory-routes.mjs', 'trash-routes.mjs'])
  const asks = /(?<!function )listFlows\(\s*\{[^}]*\bsolo\b/ // a call that passes solo; never the definition in flows.mjs
  const files = [...fs.readdirSync(ROOT).filter(f => f.endsWith('.mjs')), ...fs.readdirSync(path.join(ROOT, 'tools')).filter(f => f.endsWith('.mjs')).map(f => `tools/${f}`)]
  const offenders = files.filter(f => asks.test(fs.readFileSync(path.join(ROOT, f), 'utf8')) && !ALLOWED.has(f))
  assert.deepEqual(offenders, [])
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/flows-solo.test.mjs`
Expected: FAIL. `each bad part of a solo field is named` fails (no solo validation), `listFlows skips solo flows by default` fails with `['orchestrated-one', 'solo-one']`, and the Since test fails. The guard test passes already; that is expected, it guards the future.

- [ ] **Step 3: Write the implementation**

In `flows.mjs`, after the `ASK_KINDS` export, add:

```js
/** What a solo flow says its session is doing: the words of public/pipeline-live.js (solo-flow.mjs sets it). */
export const SOLO_LIVE = ['working', 'quiet', 'waiting', 'idle']
```

In `flows.mjs`, directly above `// ═══ Validation ═══`, add:

```js
/**
 * A solo flow's own field (solo-flow.mjs writes it; the spec is docs/superpowers/specs/2026-12-18-solo-walkthrough-design.md):
 * which task it is, how far each session was read, when its newest step happened, how many old steps were folded
 * away, the next node number, and what its session is doing now. ⚠️ Its PRESENCE is what makes a flow solo:
 * listFlows skips such a flow unless asked, and the flow CLI refuses it.
 */
function validateSolo(solo) {
  if (!solo || typeof solo !== 'object' || Array.isArray(solo)) return ['solo must be a JSON object']
  const problems = []
  const count = v => Number.isInteger(v) && v >= 0
  if (!isText(solo.task)) problems.push('solo.task must be non-empty text')
  if (!solo.sessions || typeof solo.sessions !== 'object' || Array.isArray(solo.sessions)) problems.push('solo.sessions must be a JSON object')
  else for (const [id, s] of Object.entries(solo.sessions)) if (!isIsoTime(s?.readTo)) problems.push(`solo.sessions.${id}.readTo must be a time`)
  if (!isIsoTime(solo.lastAt)) problems.push('solo.lastAt must be a time')
  if (!count(solo.folded)) problems.push('solo.folded must be a whole number, 0 or more')
  if (!count(solo.seq)) problems.push('solo.seq must be a whole number, 0 or more')
  if (!SOLO_LIVE.includes(solo.live)) problems.push(`solo.live ${oneOf(SOLO_LIVE)}`)
  return problems
}
```

In `validateFlow`, after the line `if (flow.retro !== undefined) problems.push(...validateRetro(flow.retro))`, add:

```js
  if (flow.solo !== undefined) problems.push(...validateSolo(flow.solo))
```

In `listFlows`, change the signature and add one line after the `archived` check:

```js
export function listFlows({ open, waiting, agent, ticket, archived, solo } = {}, tally = null) {
```

```js
    if (archived !== 'any' && Boolean(archived) !== Boolean(flow.archivedAt)) continue
    // a solo flow (solo-flow.mjs) is a session working alone, never orchestration work: skipped unless asked for
    if (solo !== 'any' && Boolean(solo) !== Boolean(flow.solo)) continue
```

Add to the doc comment above `listFlows`:

```js
 * Solo flows (a `solo` field) are left out the same way: `{ solo: true }` lists ONLY them and `{ solo: 'any' }`
 * both. ⚠️ Only a caller that SHOWS or WRITES solo flows may ask (test/flows-solo.test.mjs holds the allow list).
```

In `writeFlow`, change the Since line:

```js
  // a solo flow is the user's own work at the keyboard: nothing to tell them about it when they come back
  if (!flow.solo && before && before !== flow.status) recordFlowStatus(flow.id, before, flow.status)
```

The Senior hold needs no change: `seniorHolds` only holds a flow that has by-hand steps or a `senior` record, and a solo flow has neither.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test test/flows-solo.test.mjs test/flows.test.mjs`
Expected: PASS, no failures.

- [ ] **Step 5: Commit**

```bash
git add flows.mjs test/flows-solo.test.mjs
git commit -m "Let the flow store hold solo flows and keep them out of the default list"
```

---

### Task 2: The flow CLI refuses a solo flow

**Files:**
- Modify: `tools/flow-cli.mjs` (the guard in `runFlow`, near line 575; the `TRASHED` messages near line 176)
- Test: `test/flows-solo.test.mjs` (append)

**Interfaces:**
- Consumes: a flow file with a `solo` field (Task 1).
- Produces: `SOLO_FLOW(id)` exported from `tools/flow-cli.mjs`, the one line every command on a solo flow answers.

- [ ] **Step 1: Write the failing test**

Append to `test/flows-solo.test.mjs`:

```js
const { runFlow, SOLO_FLOW } = await import('../tools/flow-cli.mjs')

test('every flow command that names a solo flow is refused in one line, and the file is untouched', () => {
  F.writeFlow(flow('solo-three', { solo: soloField() }))
  const before = fs.readFileSync(path.join(F.FLOWS_DIR, 'solo-three.json'), 'utf8')
  for (const argv of [['step', 'solo-three', 'Do a thing'], ['say', 'solo-three', 'Did a thing'], ['status', 'solo-three', 'done'], ['show', 'solo-three']]) {
    const res = runFlow(argv, { by: 'Agent 3', cwd: os.tmpdir() })
    assert.equal(res.code, 1, argv.join(' '))
    assert.equal(res.out, SOLO_FLOW('solo-three'), argv.join(' '))
  }
  assert.equal(fs.readFileSync(path.join(F.FLOWS_DIR, 'solo-three.json'), 'utf8'), before)
})

test('flow write cannot replace a solo flow either', () => {
  const file = path.join(os.tmpdir(), `solo-write-${process.pid}.json`)
  fs.writeFileSync(file, JSON.stringify(flow('solo-three', { title: 'Taken over' })))
  const res = runFlow(['write', file], { by: 'Agent 3', cwd: os.tmpdir() })
  fs.rmSync(file, { force: true })
  assert.equal(res.code, 1)
  assert.equal(res.out, SOLO_FLOW('solo-three'))
  assert.equal(F.readFlow('solo-three').title, 'A task')
})

test('a command on an orchestrated flow is not refused as solo', () => {
  F.writeFlow(flow('orchestrated-three'))
  assert.notEqual(runFlow(['show', 'orchestrated-three'], { by: 'Agent 3', cwd: os.tmpdir() }).out, SOLO_FLOW('orchestrated-three'))
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/flows-solo.test.mjs`
Expected: FAIL. `SOLO_FLOW is not a function`.

- [ ] **Step 3: Write the implementation**

In `tools/flow-cli.mjs`, after the `TRASHED_NEW` line, add:

```js
/**
 * What every command on a solo flow answers (flows.mjs validateSolo, solo-flow.mjs): the dashboard wrote that flow
 * for a session working alone, and it is the only writer. One line, so the agent stops.
 */
export const SOLO_FLOW = id => `Flow ${id} is a solo walkthrough the dashboard writes by itself. Leave it alone; start your own flow with flow new.`

/** True when the stored flow `id` is a solo one. A missing or unreadable file is not. */
function isSoloFlow(id) {
  try {
    return Boolean(readFlow(id)?.solo)
  } catch {
    return false
  }
}
```

In `runFlow`, directly after the `isTrashed` guard line, add:

```js
    if (!['new', 'write', 'list', 'rules'].includes(cmd) && isSoloFlow(f._[0])) return fail(SOLO_FLOW(f._[0]))
```

In `cmdWrite` (the line `if (isTrashed(incoming.id)) return fail(TRASHED(incoming.id))`, near line 336), add directly after it:

```js
  if (isSoloFlow(incoming.id)) return fail(SOLO_FLOW(incoming.id)) // a rewrite would replace the dashboard's walkthrough
```

`readFlow` is already imported in this file.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test test/flows-solo.test.mjs test/flow-cli.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add tools/flow-cli.mjs test/flows-solo.test.mjs
git commit -m "Refuse every flow command on a solo flow"
```

---

### Task 3: Move the task keying out of the Flow view into a shared module

No test covers `flow.mjs`'s keying today (no test imports `buildFlow`). So this task first pins the behaviour with tests against the new module, then moves the code.

**Files:**
- Create: `flow-keys.mjs`
- Modify: `flow.mjs` (remove the moved functions and constants, import them)
- Modify: `package.json` (`checkList`)
- Test: `test/flow-keys.test.mjs`

**Interfaces:**
- Produces, all exported from `flow-keys.mjs`:
  - `gitSteps(command) -> [{ verb, args }]`
  - `resolveBackgroundTests(events) -> void` (marks `e._later` on test events)
  - `classify(e, lane, ctx) -> item | null`. `item.type` is one of `note`, `brief`, `heard`, `edit`, `commit`, `merge`, `push`, `test`, `explore`, `spawn`, `message`. `lane` is `{ briefFrom }`. `ctx` needs `nameOf(key, fallback)`, `coordinator`, `subById` (a Map).
  - `explicitKey(e, ctx) -> { keys: [string] } | null`. `ctx` needs `idsOfTree(name) -> [ticket ids]` and `keyOfId(id) -> string`.
  - `keyEvents(events, ctx) -> [string]`, one key per event: a ticket id, ids joined with `+`, `wt:<worktree>`, or `none`.

- [ ] **Step 1: Write the failing test**

Create `test/flow-keys.test.mjs`:

```js
// Tests for flow-keys.mjs: which task a transcript event belongs to, and what kind of step it is. The Flow view
// (flow.mjs) and solo walkthroughs (solo-flow.mjs) both read events through it. Pure: events built by hand.

import { test } from 'node:test'
import assert from 'node:assert/strict'

const { useTicketPrefixes } = await import('../transcripts.mjs')
const K = await import('../flow-keys.mjs')
useTicketPrefixes(['FLIN'])

const ctx = {
  idsOfTree: name => (name === 'flin-7-tree' ? ['FLIN-7'] : []),
  keyOfId: id => id,
  nameOf: (key, fallback) => fallback || key,
  coordinator: 'Master',
  subById: new Map(),
}
let n = 0
const t = () => new Date(Date.UTC(2026, 11, 18, 7, 0, n++)).toISOString()
const user = text => ({ kind: 'user', t: t(), text })
const bash = (command, extra = {}) => ({ kind: 'tool', tool: 'Bash', t: t(), command, result: '', ...extra })
const edit = file => ({ kind: 'tool', tool: 'Edit', t: t(), file, edits: [{}] })
const text = s => ({ kind: 'text', t: t(), text: s })

test('an event that names a ticket is keyed to it, and what follows with no name carries it', () => {
  assert.deepEqual(K.keyEvents([user('Fix FLIN-1 please'), edit('src/a.js'), bash('npm test')], ctx), ['FLIN-1', 'FLIN-1', 'FLIN-1'])
})

test('a request that names nothing takes the task of what comes right after it', () => {
  assert.deepEqual(K.keyEvents([user('continue'), bash('git log FLIN-2'), edit('src/a.js')], ctx), ['FLIN-2', 'FLIN-2', 'FLIN-2'])
})

test('a request that names nothing, with nothing named after it, is its own untitled work', () => {
  const keys = K.keyEvents([user('Fix FLIN-1'), edit('src/a.js'), user('now look at the dashboard'), edit('other/b.js')], ctx)
  assert.deepEqual(keys, ['FLIN-1', 'FLIN-1', 'none', 'none'])
})

test('a worktree path is keyed by the ticket in its branch, else by the worktree', () => {
  assert.deepEqual(K.keyEvents([edit('C:/repo/.claude/worktrees/flin-7-tree/src/a.js')], ctx), ['FLIN-7'])
  assert.deepEqual(K.keyEvents([edit('C:/repo/.claude/worktrees/spike/src/a.js')], ctx), ['wt:spike'])
})

test('the agent own prose never names a task', () => {
  assert.equal(K.explicitKey(text('FLIN-9 looks related'), ctx), null)
})

test('classify says what kind of step an event is', () => {
  const kind = e => K.classify(e, { briefFrom: 'You' }, ctx)?.type
  assert.equal(kind(user('hello')), 'brief')
  assert.equal(kind(text('Checking the tests next')), 'note')
  assert.equal(kind(edit('src/a.js')), 'edit')
  assert.equal(kind(bash('git commit -m x')), 'commit')
  assert.equal(kind(bash('git push origin feat/x')), 'push')
  assert.equal(kind(bash('git merge origin/dev')), 'merge')
  assert.equal(kind(bash('npm test', { testing: true })), 'test')
  assert.equal(kind(bash('ls')), 'explore')
  assert.equal(kind({ kind: 'tool', tool: 'Read', t: t(), file: 'a.js' }), 'explore')
  assert.equal(kind({ kind: 'tool', tool: 'Agent', t: t(), summary: 'look' }), 'spawn')
  assert.equal(kind({ kind: 'tool', tool: 'TodoWrite', t: t() }), null)
})

test('a commit and push on one line is a commit that was pushed', () => {
  const it = K.classify(bash('git commit -m x && git push'), { briefFrom: 'You' }, ctx)
  assert.equal(it.type, 'commit')
  assert.equal(it.pushed, true)
})

test('flow.mjs no longer holds its own copy of the keying', async () => {
  const fs = await import('node:fs')
  const src = fs.readFileSync(new URL('../flow.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /^function (classify|explicitKey|keyEvents|resolveBackgroundTests|gitSteps)\b/m)
  assert.match(src, /from '\.\/flow-keys\.mjs'/)
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/flow-keys.test.mjs`
Expected: FAIL with `Cannot find module ... flow-keys.mjs`.

- [ ] **Step 3: Move the code**

Create `flow-keys.mjs` with this header, then MOVE (cut and paste, unchanged) the listed constants and functions from `flow.mjs` into it and add `export` to the functions named in Interfaces:

```js
// Which task a transcript event belongs to, and what kind of step it is. Shared by the Flow view (flow.mjs) and
// solo walkthroughs (solo-flow.mjs), so both read a transcript the same way. Moved here from flow.mjs unchanged.
//
// Which task: a worktree path in the event (its branch's ticket ids), else a ticket id it names (prompts,
// messages, commands, paths; never the agent's own prose), else the task of the event before it. A prompt or
// message that names nothing takes the task of what comes right after it; with nothing named after it either,
// the key is 'none'.
// Pure: events in, keys and items out.

import { OUTCOME } from './flow-nodes.mjs'
import { testOutcome } from './report.mjs'
import { idsInText } from './transcripts.mjs'
```

Move from `flow.mjs`:

- constants: `WORKTREE_IN_TEXT`, `EDIT_TOOLS`, `EXPLORE_TOOLS`, `SKIP_TOOLS`, `GIT_STEP`, `SHELL_EDIT`, `COMMIT_IN_RESULT`, `LOG_PATH`
- helpers: `ms`, `normPath`, `harnessFree`, `refsIn`, `commitsInResult` (copy `ms` if `flow.mjs` still uses it; keep one in each file)
- functions: `gitSteps`, `resolveBackgroundTests`, `classify`, `explicitKey`, `keyEvents`

In `flow.mjs`, replace them with one import, and delete any import that is now unused there (`testOutcome`, `idsInText`, `OUTCOME` if nothing else in the file uses them; check with a search before deleting):

```js
import { classify, gitSteps, keyEvents, resolveBackgroundTests } from './flow-keys.mjs'
```

`pushCount` stays in `flow.mjs` (the server imports it from there) and uses the imported `gitSteps`. Update the header comment of `flow.mjs`: where it describes which task an event belongs to, add `(flow-keys.mjs)`.

In `package.json`, add `node --check flow-keys.mjs && ` to `checkList` directly before `node --check flow.mjs`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test test/flow-keys.test.mjs`
Expected: PASS.

Run: `node --test test/*.test.mjs` and `node tools/check.mjs`
Expected: every test passes and the check lists one more file than before, with no failure. If `node tools/check.mjs` names `flow.mjs`, an import was left unused or a moved name is still referenced: fix that, do not restore the copy.

- [ ] **Step 5: Commit**

```bash
git add flow-keys.mjs flow.mjs package.json test/flow-keys.test.mjs
git commit -m "Move the task keying out of the Flow view into a shared module"
```

---

### Task 4: Who is solo, and which flow a task becomes

**Files:**
- Create: `solo-flow.mjs`
- Modify: `package.json` (`checkList`)
- Test: `test/solo-flow.test.mjs`

**Interfaces:**
- Produces, exported from `solo-flow.mjs`:
  - `SOLO`: `{ maxSteps: 40, idleMs: 1_800_000, firstStartMs: 86_400_000, storyLines: 8, title: 70, note: 160 }`
  - `isSolo(session, config) -> boolean`. `session` is `{ name, pinned, own }`; `own` is true for a run the dashboard itself started (Part 2 sets it). `config` is `{ coordinator, codingAgents }`.
  - `agentOf(session) -> string`: the session's name when it fits the store's agent label rule and is not `You`, else `Solo`.
  - `flowIdOf(key, sessionId, startedAt) -> string`
  - `ticketsOf(key) -> [string]`

- [ ] **Step 1: Write the failing test**

Create `test/solo-flow.test.mjs`:

```js
// Tests for solo-flow.mjs: the pure rules of solo walkthroughs. Which sessions are solo, which flow a task
// becomes, how events become steps and notes, the fold, and when a flow finishes and reopens.
// Spec: docs/superpowers/specs/2026-12-18-solo-walkthrough-design.md. Pure: everything is built by hand.

import { test } from 'node:test'
import assert from 'node:assert/strict'

const { useTicketPrefixes } = await import('../transcripts.mjs')
const S = await import('../solo-flow.mjs')
useTicketPrefixes(['FLIN'])

const CONFIG = { coordinator: 'master', codingAgents: { 'agent-1': 'Agent 1' } }

test('a session that is not the coordinator, not a coding agent, not pinned and not the dashboard own run is solo', () => {
  assert.equal(S.isSolo({ name: 'side quest' }, CONFIG), true)
  assert.equal(S.isSolo({ name: undefined }, CONFIG), true)
  assert.equal(S.isSolo({ name: 'master' }, CONFIG), false)
  assert.equal(S.isSolo({ name: 'agent-1' }, CONFIG), false)
  assert.equal(S.isSolo({ name: 'side quest', pinned: true }, CONFIG), false)
  assert.equal(S.isSolo({ name: 'side quest', own: true }, CONFIG), false)
  assert.equal(S.isSolo(null, CONFIG), false)
})

test('a config with no coding agents still tells a solo session', () => {
  assert.equal(S.isSolo({ name: 'x' }, { coordinator: 'master' }), true)
})

test('the agent on a solo flow is the session name when the store accepts it, else Solo', () => {
  assert.equal(S.agentOf({ name: 'side quest' }), 'side quest')
  assert.equal(S.agentOf({ name: undefined }), 'Solo')
  assert.equal(S.agentOf({ name: 'has "quotes"' }), 'Solo')
  assert.equal(S.agentOf({ name: 'you' }), 'Solo')
  assert.equal(S.agentOf({ name: 'x'.repeat(41) }), 'Solo')
})

test('a ticket task has one flow id for every session; a worktree task too', () => {
  assert.equal(S.flowIdOf('FLIN-289', 'aaaaaaaa-1111', '2026-12-18T07:00:00.000Z'), 'solo-flin-289')
  assert.equal(S.flowIdOf('FLIN-289', 'bbbbbbbb-2222', '2026-12-19T07:00:00.000Z'), 'solo-flin-289')
  assert.equal(S.flowIdOf('FLIN-1+FLIN-2', 'aaaaaaaa-1111', '2026-12-18T07:00:00.000Z'), 'solo-flin-1-flin-2')
  assert.equal(S.flowIdOf('wt:Spike_One', 'aaaaaaaa-1111', '2026-12-18T07:00:00.000Z'), 'solo-wt-spike-one')
})

test('untitled work belongs to one session and is named by when it started', () => {
  assert.equal(S.flowIdOf('none', 'D75ABF38-b193-4351', '2026-12-18T07:22:05.123Z'), 'solo-ask-d75abf38-20261218072205')
  assert.match(S.flowIdOf('none', 'D75ABF38-b193-4351', '2026-12-18T07:22:05.123Z'), /^[a-z0-9-]+$/)
})

test('a task key gives the flow its tickets', () => {
  assert.deepEqual(S.ticketsOf('FLIN-289'), ['FLIN-289'])
  assert.deepEqual(S.ticketsOf('FLIN-1+FLIN-2'), ['FLIN-1', 'FLIN-2'])
  assert.deepEqual(S.ticketsOf('wt:spike'), [])
  assert.deepEqual(S.ticketsOf('none'), [])
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/solo-flow.test.mjs`
Expected: FAIL with `Cannot find module ... solo-flow.mjs`.

- [ ] **Step 3: Write the implementation**

Create `solo-flow.mjs`:

```js
// Solo walkthroughs: the pure rules. A session working alone (not the coordinator, not a named coding agent)
// leaves no flow behind, so the dashboard writes one for each task it works on, with a `solo` field
// (flows.mjs validateSolo). Spec: docs/superpowers/specs/2026-12-18-solo-walkthrough-design.md.
//
//   isSolo(session, config)          which sessions count
//   flowIdOf(key, sessionId, t)      the flow a task becomes: one per ticket or worktree, ACROSS sessions;
//                                    untitled work belongs to the one session that did it
//   applyItems(flow, items)          events (already classified, flow-keys.mjs) -> steps and notes, ADDED to the
//                                    flow: the dashboard holds only the newest 500 events of a transcript, so a
//                                    walkthrough is never rebuilt, only extended
//   fold(flow)                       keep the newest SOLO.maxSteps steps
//   storyOf(flow)                    the newest notes as the flow's story
//   advance({ sessions, stored, trashed, now, ctx })   one pass: the flows to write
//
// ⚠️ Only solo-watch.mjs writes what this returns. Nothing here reads or writes a file, and nothing calls a model.
// A step holds a title, times, file paths and the agent's own one-line update: never command output.

export const SOLO = Object.freeze({
  maxSteps: 40, // steps a flow keeps; older ones are folded into `Earlier: N steps`
  idleMs: 30 * 60_000, // with no session working on it this long, a flow is done
  firstStartMs: 24 * 3_600_000, // a NEW flow only comes from events this recent: history is not backfilled
  storyLines: 8, // flow-story.mjs STORY_MAX.lines
  title: 70, // a flow title made from the user's request
  note: 160, // one note on a step
})

/** flows.mjs AGENT_LABEL: what the store accepts as a flow's agent. MUST CHANGE IN LOCKSTEP. */
const AGENT_LABEL = /^[A-Za-z0-9 ._-]{1,40}$/
const YOU = /^\s*you\s*$/i // flow-story.mjs keeps that name for the user's own story lines
const TICKET = /^[A-Z]+-\d+$/
const slug = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

/**
 * True for a session working alone. `own` marks a run the dashboard itself started (the Ask drawer, the stand-up
 * writer, the generators, the answer relay): solo-watch.mjs sets it. A pinned agent is an orchestration agent
 * whose session is closed.
 */
export function isSolo(session, config) {
  if (!session || session.pinned || session.own) return false
  if (session.name === config.coordinator) return false
  return !Object.hasOwn(config.codingAgents || {}, session.name ?? '')
}

/** The agent a solo flow is filed under: the session's name when the store takes it, else Solo. */
export const agentOf = session => (AGENT_LABEL.test(session?.name ?? '') && !YOU.test(session.name) ? session.name : 'Solo')

/**
 * The flow a task key (flow-keys.mjs keyEvents) becomes. A ticket and a worktree have ONE flow whatever session
 * works on them. Untitled work ('none') is one session's, named by its session and the second it started.
 */
export function flowIdOf(key, sessionId, startedAt) {
  if (key === 'none') return `solo-ask-${slug(sessionId).slice(0, 8)}-${String(startedAt).replace(/\D/g, '').slice(0, 14)}`
  if (key.startsWith('wt:')) return `solo-wt-${slug(key.slice(3))}`
  return `solo-${slug(key)}`
}

/** The ticket ids in a task key: `FLIN-1+FLIN-2` is two, a worktree or untitled work none. */
export const ticketsOf = key => String(key).split('+').filter(id => TICKET.test(id))
```

In `package.json`, add `node --check solo-flow.mjs && ` to `checkList` directly after `node --check flow-keys.mjs && `.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test test/solo-flow.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add solo-flow.mjs package.json test/solo-flow.test.mjs
git commit -m "Tell a solo session, and name the flow each of its tasks becomes"
```

---

### Task 5: Events become steps, notes and a story, added to the flow

**Files:**
- Modify: `solo-flow.mjs`
- Test: `test/solo-flow.test.mjs` (append)

**Interfaces:**
- Consumes: items from `classify` (Task 3): `{ type, t, text?, file?, shell?, commits?, ev? }`.
- Produces, exported from `solo-flow.mjs`:
  - `applyItems(flow, items) -> flow` (mutates and returns it). Stored node shape:
    `{ id: 'n<seq>', type: 'step' | 'check' | 'note', title, status?: 'doing' | 'done', why?, evidence?, solo: { kind, t, t2, files?, shell?, verdict?, commits? } }`.
    A `note` node (the user's request) has no status. `check` is a test step.
  - `closeSteps(flow) -> flow`: every `doing` node becomes `done`.
  - `fold(flow) -> flow`
  - `storyOf(flow) -> [{ id, who, did, at }]`

- [ ] **Step 1: Write the failing test**

Append to `test/solo-flow.test.mjs`:

```js
const { validateFlow } = await import('../flows.mjs')

const T0 = Date.UTC(2026, 11, 18, 7, 0, 0)
const at = sec => new Date(T0 + sec * 1000).toISOString()
const blank = (extra = {}) => ({
  id: 'solo-flin-1', title: 'A task', agent: 'Solo', tickets: ['FLIN-1'], status: 'open', why: '', createdAt: at(0), updatedAt: at(0), nodes: [],
  solo: { task: 'FLIN-1', sessions: {}, lastAt: at(0), folded: 0, seq: 0, live: 'working' }, ...extra,
})
const titles = f => f.nodes.map(n => n.title)

test('a run of one kind of action is one step, and the newest step is the one in progress', () => {
  const f = S.applyItems(blank(), [
    { type: 'explore', t: at(1) }, { type: 'explore', t: at(2) },
    { type: 'edit', t: at(3), file: 'src/a.js' }, { type: 'edit', t: at(4), file: 'src/b.js' }, { type: 'edit', t: at(5), file: 'src/a.js' },
  ])
  assert.deepEqual(titles(f), ['Explored', 'Edited 2 files'])
  assert.deepEqual(f.nodes.map(n => n.status), ['done', 'doing'])
  assert.deepEqual(f.nodes.map(n => n.id), ['n1', 'n2'])
  assert.equal(f.solo.seq, 2)
  assert.deepEqual(validateFlow(f), [])
})

test('one file is said as one file, and an edit through the shell as that', () => {
  assert.deepEqual(titles(S.applyItems(blank(), [{ type: 'edit', t: at(1), file: 'src/a.js' }])), ['Edited 1 file'])
  assert.deepEqual(titles(S.applyItems(blank(), [{ type: 'edit', t: at(1), shell: true }])), ['Edited via shell'])
})

test('the user request is a line of its own, cut short at a whole word', () => {
  const f = S.applyItems(blank(), [{ type: 'brief', t: at(1), text: 'Please retire the race search secrets from every environment and the rotation runbook too\nmore lines' }])
  assert.equal(f.nodes[0].type, 'note')
  assert.match(f.nodes[0].title, /^You asked: Please retire the race search secrets/)
  assert.ok(f.nodes[0].title.length <= 'You asked: '.length + S.SOLO.title)
  assert.equal(f.nodes[0].status, undefined)
  assert.deepEqual(validateFlow(f), [])
})

test('the agent own update rides along with the step it followed, on one line', () => {
  const f = S.applyItems(blank(), [{ type: 'edit', t: at(1), file: 'a.js' }, { type: 'note', t: at(2), text: 'Full suite is green.\n\nChecking the browser next.' }])
  assert.equal(f.nodes[0].why, 'Full suite is green. Checking the browser next.')
})

test('a test step is a check that says how the tests ended', () => {
  const run = (result, isError) => ({ type: 'test', t: at(1), ev: { kind: 'tool', tool: 'Bash', command: 'node --test', t: at(1), doneAt: at(2), result, isError } })
  const pass = S.applyItems(blank(), [run('ℹ pass 12\nℹ fail 0', false)])
  assert.equal(pass.nodes[0].type, 'check')
  assert.equal(pass.nodes[0].title, 'Ran tests: passed')
  assert.equal(S.applyItems(blank(), [run('ℹ pass 11\nℹ fail 1', true)]).nodes[0].title, 'Ran tests: failed')
  assert.equal(S.applyItems(blank(), [{ type: 'test', t: at(1), ev: { kind: 'tool', tool: 'Bash', command: 'node --test', t: at(1) } }]).nodes[0].title, 'Ran tests')
})

test('a commit step carries its commits as evidence', () => {
  const f = S.applyItems(blank(), [{ type: 'commit', t: at(1), commits: [{ sha: 'a08f496', subject: 'Show the state' }] }, { type: 'commit', t: at(2), commits: [{ sha: 'b7a4959', subject: 'Second' }] }])
  assert.deepEqual(titles(f), ['Committed 2'])
  assert.deepEqual(f.nodes[0].evidence.map(e => [e.kind, e.ref]), [['commit', 'a08f496'], ['commit', 'b7a4959']])
  assert.deepEqual(validateFlow(f), [])
})

test('push, merge and a subagent are a step each; messages are not steps', () => {
  const f = S.applyItems(blank(), [{ type: 'push', t: at(1) }, { type: 'merge', t: at(2) }, { type: 'spawn', t: at(3) }, { type: 'message', t: at(4) }, { type: 'heard', t: at(5) }])
  assert.deepEqual(titles(f), ['Pushed', 'Merged', 'Spawned subagent'])
})

test('a second pass extends the step in progress and never writes it twice', () => {
  const f = S.applyItems(blank(), [{ type: 'edit', t: at(1), file: 'a.js' }])
  S.applyItems(f, [{ type: 'edit', t: at(2), file: 'b.js' }, { type: 'edit', t: at(3), file: 'a.js' }])
  assert.deepEqual(titles(f), ['Edited 2 files'])
  assert.equal(f.nodes[0].solo.t, at(1))
  assert.equal(f.nodes[0].solo.t2, at(3))
})

test('a step that was closed is not extended: the same kind again is a new step', () => {
  const f = S.closeSteps(S.applyItems(blank(), [{ type: 'edit', t: at(1), file: 'a.js' }]))
  assert.deepEqual(f.nodes.map(n => n.status), ['done'])
  S.applyItems(f, [{ type: 'edit', t: at(9), file: 'b.js' }])
  assert.deepEqual(titles(f), ['Edited 1 file', 'Edited 1 file'])
})

test('past 40 steps the oldest are folded away and counted', () => {
  const f = blank()
  for (let i = 0; i < 45; i++) S.applyItems(f, [{ type: i % 2 ? 'edit' : 'explore', t: at(i), file: `f${i}.js` }])
  S.fold(f)
  assert.equal(f.nodes.length, S.SOLO.maxSteps)
  assert.equal(f.solo.folded, 5)
  assert.equal(f.nodes[f.nodes.length - 1].id, 'n45')
  assert.deepEqual(validateFlow(f), [])
})

test('the story is the newest eight notes, each within the story limit', () => {
  const f = blank()
  for (let i = 0; i < 10; i++) S.applyItems(f, [{ type: i % 2 ? 'edit' : 'explore', t: at(i), file: 'a.js' }, { type: 'note', t: at(i), text: `Note ${i} ${'word '.repeat(40)}` }])
  const story = S.storyOf(f)
  assert.equal(story.length, 8)
  assert.match(story[0].did, /^Note 2 /)
  assert.match(story[7].did, /^Note 9 /)
  assert.ok(story.every(l => l.did.length <= 140 && l.who === 'Solo'))
  assert.deepEqual(story.map(l => l.id), ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'])
  f.output = { story }
  assert.deepEqual(validateFlow(f), [])
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/solo-flow.test.mjs`
Expected: FAIL. `S.applyItems is not a function`.

- [ ] **Step 3: Write the implementation**

In `solo-flow.mjs`, add these imports under the header comment:

```js
import { OUTCOME } from './flow-nodes.mjs'
import { clip } from './flow-story.mjs'
import { testOutcome } from './report.mjs'
```

Add below `ticketsOf`:

```js
// ═══ Steps ═══

// A run of one of these is ONE step ("Edited 6 files"); a request and a subagent stay one each.
const COLLAPSE = new Set(['explore', 'edit', 'test', 'commit', 'merge', 'push'])
// The item kinds that are steps of a walkthrough. A message to or from another agent is not: a solo session has none worth a line.
const STEP = new Set([...COLLAPSE, 'spawn'])
const FILES_MAX = 200 // paths one edit step remembers, to count its files across passes
const STORY_DID = 140 // flow-story.mjs STORY_MAX.did
const oneLine = s => String(s ?? '').replace(/\s+/g, ' ').trim()
const firstLine = s => String(s ?? '').trim().split('\n')[0]

/** What a step is called, from what it has counted so far. */
function titleOf(s) {
  switch (s.kind) {
    case 'explore': return 'Explored'
    case 'edit': return s.files.length ? `Edited ${s.files.length} ${s.files.length === 1 ? 'file' : 'files'}` : 'Edited via shell'
    case 'test': return s.verdict ? `Ran tests: ${s.verdict}` : 'Ran tests'
    case 'commit': return s.commits.length > 1 ? `Committed ${s.commits.length}` : 'Committed'
    case 'merge': return 'Merged'
    case 'push': return 'Pushed'
    default: return 'Spawned subagent'
  }
}

/** How a test run ended, in a word, or '' while that is not known (report.mjs testOutcome; a background run read later, flow-keys.mjs). */
function verdictOf(ev) {
  const v = ev?._later?.verdict || (ev?.result != null ? OUTCOME[testOutcome(ev)] : '')
  return v === 'pass' ? 'passed' : v === 'fail' ? 'failed' : ''
}

function newNode(flow, type, title, extra) {
  const node = { id: `n${++flow.solo.seq}`, type, title, ...extra }
  flow.nodes.push(node)
  return node
}

/** Fold one more item into the step it belongs to, and say the step again. */
function absorb(node, it) {
  const s = node.solo
  s.t2 = it.t
  if (it.type === 'edit') {
    if (it.shell) s.shell = (s.shell || 0) + 1
    else if (it.file && !s.files.includes(it.file) && s.files.length < FILES_MAX) s.files.push(it.file)
  }
  if (it.type === 'test') s.verdict = verdictOf(it.ev) || s.verdict
  if (it.type === 'commit') {
    for (const c of it.commits || []) {
      if (!c?.sha || s.commits.includes(c.sha)) continue
      s.commits.push(c.sha)
      node.evidence = [...(node.evidence || []), { kind: 'commit', ref: c.sha, label: clip(oneLine(c.subject) || c.sha, 80) }]
    }
  }
  node.title = titleOf(s)
}

/** Every step in progress is finished: nothing more will be added to it. */
export function closeSteps(flow) {
  for (const n of flow.nodes) if (n.status === 'doing') n.status = 'done'
  return flow
}

/**
 * Add classified events (flow-keys.mjs classify, oldest first) to the flow's steps. The step in progress is
 * extended when the next item is the same kind; anything else closes it and starts a new one. The agent's own
 * prose becomes the note of the step it followed.
 */
export function applyItems(flow, items) {
  let last = flow.nodes[flow.nodes.length - 1] || null
  for (const it of items) {
    if (it.type === 'note') {
      const note = clip(oneLine(it.text), SOLO.note)
      if (last && note) last.why = note
      continue
    }
    if (it.type === 'brief') {
      closeSteps(flow)
      last = newNode(flow, 'note', `You asked: ${clip(oneLine(firstLine(it.text)), SOLO.title) || 'something'}`, { solo: { kind: 'brief', t: it.t, t2: it.t } })
      continue
    }
    if (!STEP.has(it.type)) continue
    const same = last?.status === 'doing' && last.solo?.kind === it.type && COLLAPSE.has(it.type)
    if (!same) {
      closeSteps(flow)
      const solo = { kind: it.type, t: it.t, t2: it.t }
      if (it.type === 'edit') solo.files = []
      if (it.type === 'commit') solo.commits = []
      last = newNode(flow, it.type === 'test' ? 'check' : 'step', '', { status: 'doing', solo })
    }
    absorb(last, it)
  }
  return flow
}

/** Keep the newest SOLO.maxSteps nodes; count the rest in solo.folded (the page says `Earlier: N steps`). */
export function fold(flow) {
  const over = flow.nodes.length - SOLO.maxSteps
  if (over > 0) {
    flow.nodes.splice(0, over)
    flow.solo.folded += over
  }
  return flow
}

/** The newest notes as the flow's story (flow-story.mjs): who, what they said, and when. */
export function storyOf(flow) {
  return flow.nodes
    .filter(n => n.why)
    .slice(-SOLO.storyLines)
    .map((n, i) => ({ id: `s${i + 1}`, who: flow.agent, did: clip(n.why, STORY_DID), at: n.solo?.t2 || flow.solo.lastAt }))
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test test/solo-flow.test.mjs`
Expected: PASS.

`report.mjs testOutcome` needs `doneAt` on the event and reads `result` and `isError`: the two sample outputs in the test give `passed` and `failed` (checked on 2026-12-18). If `validateFlow` names a problem with a story line or an evidence entry, read that validator in `flows.mjs` (`validateStory`, the evidence loop in `validateFlow`) and shape the line to it; the rule under test does not change.

- [ ] **Step 5: Commit**

```bash
git add solo-flow.mjs test/solo-flow.test.mjs
git commit -m "Turn a solo session events into steps, notes and a story"
```

---

### Task 6: One pass: the flows to write

**Files:**
- Modify: `solo-flow.mjs`
- Test: `test/solo-flow.test.mjs` (append)

**Amended 2026-12-18, before this task was built.** The first version of this task read every event in the feed, a tool call still running included. A test read while it ran was filed as `Ran tests` with no verdict, and `readTo` moved past it for good, though the spec says a test step reads `Ran tests: passed` or `failed`. So this task now adds one constant, `SOLO.pendingMs`, and one rule, `holdAt`: a pass reads nothing at or after the time of the first tool call that has no result yet. The test helpers below give every finished tool call a `doneAt`, the way the transcript feed does (`transcripts.mjs` sets `doneAt` when the result arrives).

**Amended again 2026-12-18, while this task was built.** The first version checked an event against the read point of the flow it is keyed to. `keyEvents` can file an earlier event under another task once a later event names one, so events already written into an untitled flow were read again into a ticket flow. The check is now the session's read point on any flow: an event is read once. One test's data changed for the same reason (the ticket in between is named by a command, not by the request), and one test was added.

**Amended a third time 2026-12-18, after the task review.** The code below changes `flows` in place, batch by batch. A throw partway through one session then kept the batches already applied and moved the read point past the rest, so those events were lost for good. In the repository, `advanceSession` works on copies of the flows it touches and writes them back only when the whole session went through; the test `a session whose pass fails partway writes nothing` pins it. For that function the repository is the reference, not the listing below.

**Interfaces:**
- Changes, in `solo-flow.mjs`: `SOLO` gains `pendingMs: 900_000` (15 minutes).
- Consumes: `classify`, `keyEvents`, `resolveBackgroundTests` from `flow-keys.mjs` (Task 3); everything from Tasks 4 and 5.
- Produces, exported from `solo-flow.mjs`:

```js
/**
 * @param o.sessions  [{ sessionId, name, events, live }]  SOLO sessions only (isSolo). `events` are the transcript
 *                    feed's (transcripts.mjs scanTranscript), oldest first. `live` is 'working' | 'quiet' |
 *                    'waiting' | 'idle' (public/pipeline-live.js words).
 * @param o.stored    every solo flow on disk, archived ones too (listFlows({ solo: true, archived: 'any' }))
 * @param o.trashed   Set of flow ids the user deleted (trash.mjs): never recreated
 * @param o.now       ms
 * @param o.ctx       { idsOfTree(name) -> [ticket ids], keyOfId(id) -> key, titleOf(key) -> text | '',
 *                      landed(key) -> boolean }
 * @returns [flow]    ONLY the flows that are new or changed, each valid for writeFlow
 */
export function advance({ sessions, stored, trashed, now, ctx })
```

- [ ] **Step 1: Write the failing test**

Append to `test/solo-flow.test.mjs`:

```js
const NOW = T0 + 3600_000
const ctx = (extra = {}) => ({ idsOfTree: () => [], keyOfId: id => id, titleOf: () => '', landed: () => false, ...extra })
const ev = {
  user: (sec, text) => ({ kind: 'user', t: at(sec), text }),
  say: (sec, text) => ({ kind: 'text', t: at(sec), text }),
  // a tool call that has its result carries `doneAt`, as in the transcript feed (transcripts.mjs)
  edit: (sec, file) => ({ kind: 'tool', tool: 'Edit', t: at(sec), doneAt: at(sec), file, edits: [{}] }),
  read: (sec, file) => ({ kind: 'tool', tool: 'Read', t: at(sec), doneAt: at(sec), file }),
  bash: (sec, command) => ({ kind: 'tool', tool: 'Bash', t: at(sec), doneAt: at(sec), command, result: '' }),
  // a test run; with no `result` it is still running: the feed holds a call before its result arrives
  run: (sec, result) => ({ kind: 'tool', tool: 'Bash', t: at(sec), command: 'node --test', testing: true, ...(result == null ? {} : { result, isError: false, doneAt: at(sec + 5) }) }),
}
const PASSED = '\u2139 pass 12\n\u2139 fail 0'
const session = (events, extra = {}) => ({ sessionId: 'd75abf38-b193', name: undefined, events, live: 'working', ...extra })
const pass = (sessions, stored = [], extra = {}) => S.advance({ sessions, stored, trashed: new Set(), now: NOW, ctx: ctx(), ...extra })
const byId = (flows, id) => flows.find(f => f.id === id)

test('a ticket a solo session works on becomes one valid flow, with its steps and how far it was read', () => {
  const out = pass([session([ev.user(3400, 'Fix FLIN-1'), ev.read(3401, 'a.js'), ev.edit(3402, 'a.js'), ev.say(3403, 'Fixed the check.')])])
  assert.equal(out.length, 1)
  const f = out[0]
  assert.equal(f.id, 'solo-flin-1')
  assert.deepEqual(f.tickets, ['FLIN-1'])
  assert.equal(f.agent, 'Solo')
  assert.equal(f.status, 'open')
  assert.deepEqual(f.nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Explored', 'Edited 1 file'])
  assert.equal(f.nodes[2].status, 'doing')
  assert.equal(f.solo.sessions['d75abf38-b193'].readTo, at(3403))
  assert.equal(f.solo.lastAt, at(3403))
  assert.equal(f.solo.live, 'working')
  assert.equal(f.output.story[0].did, 'Fixed the check.')
  assert.deepEqual(validateFlow(f), [])
})

test('the title is the ticket title when a source knows it, else the ticket id', () => {
  const events = [ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')]
  assert.equal(pass([session(events)])[0].title, 'FLIN-1')
  assert.equal(pass([session(events)], [], { ctx: ctx({ titleOf: () => 'Retire the secrets' }) })[0].title, 'Retire the secrets')
})

test('looking without doing makes no flow: a task needs an edit, a test, a commit, a merge or a push', () => {
  assert.deepEqual(pass([session([ev.user(3400, 'What is FLIN-1 about?'), ev.read(3401, 'a.js')])]), [])
})

test('a second pass adds only what is new, and returns nothing when nothing changed', () => {
  const events = [ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')]
  const first = pass([session(events)])
  assert.deepEqual(pass([session(events)], first), [])
  const second = pass([session([...events, ev.edit(3410, 'b.js')])], first)
  assert.deepEqual(second[0].nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 2 files'])
})

test('the same ticket in a new session continues the same flow', () => {
  const first = pass([session([ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')])])
  const second = pass([session([ev.user(3500, 'More on FLIN-1'), ev.edit(3502, 'c.js')], { sessionId: 'eeeeeeee-2222' })], first)
  assert.equal(second.length, 1)
  assert.equal(second[0].id, 'solo-flin-1')
  assert.deepEqual(Object.keys(second[0].solo.sessions).sort(), ['d75abf38-b193', 'eeeeeeee-2222'])
  assert.deepEqual(second[0].nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 1 file', 'You asked: More on FLIN-1', 'Edited 1 file'])
})

test('work that names no ticket is a flow of its own, titled with the request, and follow-up requests continue it', () => {
  const events = [ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js'), ev.user(3410, 'now update the dashboard UI'), ev.edit(3412, 'dash/x.js')]
  const first = pass([session(events)])
  const ask = first.find(f => f.id.startsWith('solo-ask-'))
  assert.equal(ask.id, 'solo-ask-d75abf38-' + at(3410).replace(/\D/g, '').slice(0, 14))
  assert.equal(ask.title, 'now update the dashboard UI')
  assert.deepEqual(ask.tickets, [])
  const second = pass([session([...events, ev.user(3420, 'yes build it'), ev.edit(3422, 'dash/y.js')])], first)
  assert.equal(second.length, 1)
  assert.equal(second[0].id, ask.id)
  assert.deepEqual(second[0].nodes.map(n => n.title), ['You asked: now update the dashboard UI', 'Edited 1 file', 'You asked: yes build it', 'Edited 1 file'])
})

test('untitled work after a ticket in between is a new flow, not the old one', () => {
  // the ticket is named by a command after a request that names nothing: keyEvents carries a ticket BACK over
  // earlier untitled work when the request itself names it (a known gap, see the spec)
  const events = [ev.user(3400, 'tidy the notes'), ev.edit(3401, 'n.md'), ev.user(3410, 'next, the ticket'), ev.bash(3411, 'git log FLIN-1'), ev.edit(3412, 'a.js'), ev.user(3420, 'now the changelog'), ev.edit(3422, 'c.md')]
  assert.equal(pass([session(events)]).filter(f => f.id.startsWith('solo-ask-')).length, 2)
})

test('an event is read once: when a later request files earlier untitled work under a ticket, its steps are not written again', () => {
  const tidy = [ev.user(3400, 'tidy the notes'), ev.edit(3401, 'n.md')]
  const first = pass([session(tidy)])
  assert.equal(first.length, 1)
  assert.ok(first[0].id.startsWith('solo-ask-'))
  const second = pass([session([...tidy, ev.user(3410, 'Fix FLIN-1'), ev.edit(3412, 'a.js')])], first)
  const flin = byId(second, 'solo-flin-1')
  assert.deepEqual(flin.nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 1 file'])
  assert.deepEqual(flin.nodes[1].solo.files, ['a.js'])
  const ask = byId(second, first[0].id) || first[0]
  assert.deepEqual(ask.nodes.map(n => n.title), ['You asked: tidy the notes', 'Edited 1 file'])
})

test('a flow is done 30 minutes after its last step when no session is working on it, not before', () => {
  const first = pass([session([ev.user(0, 'Fix FLIN-1'), ev.edit(10, 'a.js')])], [], { now: T0 + 20_000 })
  const idle = [session([ev.user(0, 'Fix FLIN-1'), ev.edit(10, 'a.js')], { live: 'idle' })]
  const early = S.advance({ sessions: idle, stored: first, trashed: new Set(), now: T0 + 10_000 + S.SOLO.idleMs - 1000, ctx: ctx() })
  assert.equal((byId(early, 'solo-flin-1') || first[0]).status, 'open')
  const late = S.advance({ sessions: idle, stored: first, trashed: new Set(), now: T0 + 10_000 + S.SOLO.idleMs, ctx: ctx() })
  assert.equal(late[0].status, 'done')
  assert.ok(late[0].nodes.every(n => n.status !== 'doing'))
  assert.equal(late[0].solo.live, 'idle')
})

test('a session still working on the task keeps it open however long it takes', () => {
  const first = pass([session([ev.user(0, 'Fix FLIN-1'), ev.edit(10, 'a.js')])], [], { now: T0 + 20_000 })
  const out = S.advance({ sessions: [session([ev.user(0, 'Fix FLIN-1'), ev.edit(10, 'a.js')], { live: 'quiet' })], stored: first, trashed: new Set(), now: T0 + 5 * 3600_000, ctx: ctx() })
  assert.equal((byId(out, 'solo-flin-1') || first[0]).status, 'open')
})

test('a flow whose session has closed is done after the 30 minutes too', () => {
  const first = pass([session([ev.user(0, 'Fix FLIN-1'), ev.edit(10, 'a.js')])], [], { now: T0 + 20_000 })
  assert.equal(S.advance({ sessions: [], stored: first, trashed: new Set(), now: T0 + 10_000 + S.SOLO.idleMs, ctx: ctx() })[0].status, 'done')
})

test('a flow whose branch landed is done at once', () => {
  const out = pass([session([ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')])], [], { ctx: ctx({ landed: key => key === 'FLIN-1' }) })
  assert.equal(out[0].status, 'done')
})

test('new work on a finished flow reopens it', () => {
  const first = pass([session([ev.user(0, 'Fix FLIN-1'), ev.edit(10, 'a.js')])], [], { now: T0 + 20_000 })
  const done = S.advance({ sessions: [], stored: first, trashed: new Set(), now: T0 + 2 * 3600_000, ctx: ctx() })
  const again = S.advance({ sessions: [session([ev.user(7300, 'FLIN-1 again'), ev.edit(7302, 'b.js')])], stored: done, trashed: new Set(), now: T0 + 7400_000, ctx: ctx() })
  assert.equal(again[0].status, 'open')
  assert.equal(again[0].nodes[again[0].nodes.length - 1].status, 'doing')
})

test('a flow the user deleted is not made again', () => {
  assert.deepEqual(pass([session([ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')])], [], { trashed: new Set(['solo-flin-1']) }), [])
})

test('a flow the user archived stays archived while steps are added', () => {
  const first = pass([session([ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')])])
  first[0].archivedAt = at(3405)
  const second = pass([session([ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js'), ev.edit(3410, 'b.js')])], first)
  assert.equal(second[0].archivedAt, at(3405))
  assert.equal(second[0].nodes.length, 2)
})

test('events older than 24 hours start no flow', () => {
  const old = [ev.user(-90_000, 'Fix FLIN-1'), ev.edit(-89_990, 'a.js')]
  assert.deepEqual(pass([session(old)]), [])
})

test('a call still running is not read past, so a test step waits for its verdict', () => {
  const events = [ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')]
  const first = pass([session([...events, ev.run(3410)])])
  assert.deepEqual(first[0].nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 1 file'])
  assert.equal(first[0].solo.sessions['d75abf38-b193'].readTo, at(3402))
  assert.equal(first[0].solo.live, 'working')
  assert.deepEqual(pass([session([...events, ev.run(3410)])], first), [])
  const second = pass([session([...events, ev.run(3410, PASSED)])], first)
  assert.deepEqual(second[0].nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 1 file', 'Ran tests: passed'])
  assert.equal(second[0].solo.sessions['d75abf38-b193'].readTo, at(3410))
})

test('what was said in the same moment as the running call waits with it, and is not lost', () => {
  const events = [ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js'), ev.say(3410, 'Running the tests.')]
  const first = pass([session([...events, ev.run(3410)])])
  assert.equal(first[0].solo.sessions['d75abf38-b193'].readTo, at(3402))
  assert.equal(first[0].nodes[1].why, undefined)
  const second = pass([session([...events, ev.run(3410, PASSED)])], first)
  assert.equal(second[0].nodes[1].why, 'Running the tests.')
  assert.equal(second[0].nodes[2].title, 'Ran tests: passed')
})

test('a call with no result after 15 minutes is read as it stands, so a lost result cannot stall the walkthrough', () => {
  assert.equal(S.SOLO.pendingMs, 15 * 60_000)
  const out = pass([session([ev.user(2000, 'Fix FLIN-1'), ev.edit(2002, 'a.js'), ev.run(2010), ev.edit(2020, 'b.js')])])
  assert.deepEqual(out[0].nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 1 file', 'Ran tests', 'Edited 1 file'])
  assert.equal(out[0].solo.sessions['d75abf38-b193'].readTo, at(2020))
})

test('a call is waited on until the 15 minutes are up, not a moment less', () => {
  const events = [ev.user(0, 'Fix FLIN-1'), ev.edit(2, 'a.js'), ev.run(10)]
  const just = S.advance({ sessions: [session(events)], stored: [], trashed: new Set(), now: T0 + 10_000 + S.SOLO.pendingMs - 1, ctx: ctx() })
  assert.deepEqual(just[0].nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 1 file'])
  const over = S.advance({ sessions: [session(events)], stored: [], trashed: new Set(), now: T0 + 10_000 + S.SOLO.pendingMs, ctx: ctx() })
  assert.deepEqual(over[0].nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 1 file', 'Ran tests'])
})

test('one session that fails does not stop the others', () => {
  const bad = { sessionId: 'bad-bad-bad', name: undefined, live: 'working', get events() { throw new Error('boom') } }
  const out = pass([bad, session([ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')])])
  assert.equal(out.length, 1)
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/solo-flow.test.mjs`
Expected: FAIL. `S.advance is not a function`.

- [ ] **Step 3: Write the implementation**

In `solo-flow.mjs`, add to the imports:

```js
import { classify, keyEvents, resolveBackgroundTests } from './flow-keys.mjs'
```

Add one line to `SOLO`, after `firstStartMs`:

```js
  pendingMs: 15 * 60_000, // a tool call with no result yet is waited on this long, then read as it stands (holdAt)
```

Add at the end of the file:

```js
// ═══ One pass ═══

// A task gets a flow only once the session DID something on it: a question, or a look around, is not a walkthrough.
const WORK = new Set(['edit', 'test', 'commit', 'merge', 'push'])
const ms = iso => Date.parse(iso)
// classify (flow-keys.mjs) asks these of its context for messages between agents; a solo session's are not steps.
const CLASSIFY_CTX = { nameOf: (key, fallback) => fallback || key || '', coordinator: '', subById: new Map() }

/** The newest time this session was read to, on any flow, and that flow. */
function lastRead(flows, sessionId) {
  let best = null
  for (const f of flows.values()) {
    const at = f.solo.sessions[sessionId]?.readTo
    if (at && (!best || ms(at) > ms(best.at))) best = { at, flow: f }
  }
  return best
}

function newFlow(id, key, session, items, ctx, at) {
  const brief = items.find(it => it.type === 'brief')
  const asked = clip(oneLine(firstLine(brief?.text)), SOLO.title)
  const title = key === 'none' ? asked || 'Untitled work' : oneLine(ctx.titleOf(key)) || (key.startsWith('wt:') ? key.slice(3) : key)
  return {
    id, title, agent: agentOf(session), tickets: ticketsOf(key), status: 'open', why: '', createdAt: at, updatedAt: at, nodes: [],
    solo: { task: key, sessions: {}, lastAt: at, folded: 0, seq: 0, live: 'idle' },
  }
}

/**
 * The time this session's reading waits at on this pass, or Infinity. A tool call is in the feed BEFORE its result
 * is (transcripts.mjs sets `doneAt` when the result arrives). Read then, a test would be filed with no verdict and
 * `readTo` would move past it for good. So nothing at or after the time of the first call still running is read:
 * by TIME, not by position, because what the agent said and the call it made in one message share a time, and
 * `readTo` is a time too. A result that never comes (a killed session) must not stall the walkthrough, so after
 * SOLO.pendingMs the call is read as it stands.
 */
function holdAt(events, now) {
  const pending = events.find(e => e.kind === 'tool' && !e.doneAt && now - ms(e.t) < SOLO.pendingMs)
  return pending ? ms(pending.t) : Infinity
}

/**
 * One session's new events, sorted into the flows they belong to. Returns the id of the flow the session is on
 * now (its newest event's), or null. `flows` is changed in place: steps added, flows created.
 */
function advanceSession(session, flows, { trashed, now, ctx }) {
  const events = session.events.filter(e => e?.t)
  resolveBackgroundTests(events)
  const keys = keyEvents(events, ctx)
  const hold = holdAt(events, now)
  const read = lastRead(flows, session.sessionId)
  const readTo = read ? ms(read.at) : -Infinity
  // untitled work continues the flow this session was last on when that one is untitled too, until a ticket comes between
  let ask = read?.flow.solo.task === 'none' ? read.flow.id : null
  const batches = new Map() // flow id -> { key, items }
  let current = null
  events.forEach((e, i) => {
    const key = keys[i]
    let id
    if (key === 'none') {
      if (ms(e.t) <= readTo) {
        // already folded in, or passed over, on an earlier pass. It was this session's untitled flow if that is
        // the flow it was last read on; a later event in the feed says otherwise by setting `current` again.
        current = read.flow.solo.task === 'none' ? read.flow.id : null
        return
      }
      ask ??= flowIdOf('none', session.sessionId, e.t)
      id = ask
    } else {
      if (ms(e.t) > readTo) ask = null
      id = flowIdOf(key, session.sessionId, e.t)
    }
    current = id
    if (ms(e.t) >= hold) return // waits for a result (holdAt); the session is still ON this flow
    // Read ONCE. keyEvents can file an earlier event under another task once a later event names one, so the check
    // is the session's read point on ANY flow, not this flow's: a step must never be written into two flows.
    if (ms(e.t) <= readTo) return
    if (!flows.has(id) && ms(e.t) < now - SOLO.firstStartMs) return
    const it = classify(e, { briefFrom: 'You' }, { ...CLASSIFY_CTX, ...ctx })
    if (!it) return
    if (!batches.has(id)) batches.set(id, { key, items: [] })
    batches.get(id).items.push(it)
  })
  for (const [id, { key, items }] of batches) {
    let flow = flows.get(id)
    if (!flow) {
      if (trashed.has(id) || !items.some(it => WORK.has(it.type))) continue
      flow = newFlow(id, key, session, items, ctx, items[0].t)
      flows.set(id, flow)
    }
    applyItems(flow, items)
    const at = items[items.length - 1].t
    flow.solo.sessions[session.sessionId] = { readTo: at }
    if (ms(at) > ms(flow.solo.lastAt)) flow.solo.lastAt = at
    flow.status = 'open' // new work reopens a finished flow
  }
  return current && flows.has(current) ? current : null
}

export function advance({ sessions, stored, trashed = new Set(), now, ctx }) {
  const flows = new Map(stored.map(f => [f.id, structuredClone(f)]))
  const before = new Map(stored.map(f => [f.id, JSON.stringify(f)]))
  const on = new Map() // flow id -> what the session on it is doing
  for (const s of sessions) {
    try {
      const id = advanceSession(s, flows, { trashed, now, ctx })
      if (id && (s.live !== 'idle' || !on.has(id))) on.set(id, s.live)
    } catch {
      // one transcript that cannot be read must not stop the others; solo-watch.mjs logs it
    }
  }
  const changed = []
  for (const flow of flows.values()) {
    const live = on.get(flow.id) || 'idle'
    flow.solo.live = live
    const quiet = now - ms(flow.solo.lastAt) >= SOLO.idleMs
    if (ctx.landed(flow.solo.task) || (live === 'idle' && quiet)) flow.status = 'done'
    if (flow.status === 'done') closeSteps(flow)
    else if (!on.has(flow.id)) closeSteps(flow) // nobody is on it now: nothing is in progress, though it is not done yet
    fold(flow)
    const story = storyOf(flow)
    if (story.length) flow.output = { ...(flow.output || {}), story }
    if (before.get(flow.id) !== JSON.stringify(flow)) changed.push(flow)
  }
  return changed
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test test/solo-flow.test.mjs`
Expected: PASS.

Notes for a failure, so the rule is fixed and not the test:
- `a second pass ... returns nothing when nothing changed`: a pass must be idempotent. If a flow comes back changed, find the field that moved (compare the two JSON strings) and stop it moving when no event is new.
- `a session still working on the task keeps it open`: `live` other than `idle` must win over the 30 minutes.
- `one session that fails does not stop the others`: the `try` must wrap the whole of one session's work, the `session.events` read included.
- `a call still running is not read past`: the hold is by time. `readTo` must stay at the last event BEFORE the running call, or the call is skipped as already read on the next pass.

- [ ] **Step 5: Run everything**

Run: `node --test test/*.test.mjs` and `node tools/check.mjs`
Expected: every test passes; the check lists two more files than before this plan (`flow-keys.mjs`, `solo-flow.mjs`) and names no failure.

- [ ] **Step 6: Commit**

```bash
git add solo-flow.mjs test/solo-flow.test.mjs
git commit -m "Work out in one pass which solo flows to write"
```

---

## What Part 2 picks up

Part 2 has its own plan. It needs these from Part 1, all in place after Task 6:

- `listFlows({ solo: true, archived: 'any' })` to read the stored solo flows, and `writeFlow` to store what `advance` returns.
- `isSolo(session, config)`, with `session.own` still to be set: Part 2 must first find out how the dashboard's own `claude -p` runs appear in the session registry (`claude-registry.mjs` reads an `entrypoint` field).
- `advance({ sessions, stored, trashed, now, ctx })`, with `ctx.idsOfTree`, `ctx.keyOfId`, `ctx.titleOf` and `ctx.landed` built in the server from the worktree list, the ticket sources and the git level check the Flow view already uses.
- The guard test's allow list already names `solo-watch.mjs`, `factory-routes.mjs` and `trash-routes.mjs`.

Added after the final review of Part 1, for Part 2 to handle:

- **Strip `derived` before `advance`.** `listFlows` adds a `derived` field to each flow it returns, and `writeFlow` does not strip it. Remove it from the stored flows before they go to `advance` (from every one, or the comparison sees a change on every pass).
- **Map the session state to the live words.** `advance` treats any `live` outside `working | quiet | waiting | idle` as `idle`. The transcript feed says `active` and `testing`; the watcher must translate them (`public/pipeline-live.js` has the rule), or a working session reads as idle and its flow finishes early.
- **`ctx.landed` is a git check.** `advance` skips it for done flows and treats a throw as not landed; still keep it cheap, it runs for every open solo flow every pass.
- **Never overwrite a flow that is not solo.** Agents can no longer create `solo-` ids, but an older ordinary flow may sit at one. Before writing a flow `advance` made, check the stored file: if it exists and has no `solo` field, skip it and log once.
- **Keep the read points of trashed flows.** The session read point is the newest `readTo` on any STORED flow. When the user deletes the flow that holds it, older events are read again, and through the keying they can come back inside another flow. Pass `advance` the read points of trashed flows too.
- **Cap the cost of a pass.** `listFlows` reads and validates every solo flow file, archived ones too, every 20 seconds, and `advance` stringifies each twice. Skip flows that are done and older than a day unless a session names their task.
- **Two known limits of reading once** are in the spec ("Adding, never rebuilding"): one task split across an untitled flow and its ticket flow, and untitled work filed under the next ticket on the first pass after a start. Decide whether Part 2 joins them.
