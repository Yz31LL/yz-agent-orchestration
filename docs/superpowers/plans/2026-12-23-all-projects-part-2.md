# All projects, Part 2: the zoom path — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From the All projects page, open one project, then one flow or one agent, then the agent's steps, then the raw line behind a step, all read-only and without switching projects; and give the phone one project and an agent's steps in phone form.

**Architecture:** The feed in `transcripts.mjs` remembers, in memory only, where in the session file each step's line is. The lens (`project-lens.mjs`) gains three readers (`agents`, `steps`, `rawLine`) built on two new pure modules (`lens-steps.mjs`, `lens-flows.mjs`) and one read-only byte reader (`lens-raw.mjs`). A new route module (`lens-zoom-routes.mjs`) serves `/api/lens/<projectId>/…`. The pages are drawn by `public/project-zoom.js` inside the All projects section; the phone gets two more read actions.

**Tech Stack:** Node 20+ ESM, no dependencies. Vanilla browser scripts (an IIFE that sets one `window.X`, the pure half above `if (!window.document) return`). Tests with `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-23-all-projects-design.md` (sections 1, 4, 5, 6, 7, 8, 9). Part 1 is merged (`d0c0e13`).

## Global Constraints

- **The lens never writes.** `project-lens.mjs` keeps importing exactly `readdirSync, readFileSync, statSync` from `node:fs`. Byte reading lives in `lens-raw.mjs`, which opens files with `'r'` only.
- **Raw lines never leave this PC.** There is no phone action for a raw line. The `raw` route also checks `hostAllowed(req.headers.host, port)` itself.
- **The phone never gets result text.** Phone steps are built on the server with `phoneStep` (never `stepOf`) and then picked field by field in `phone-projects.mjs`.
- **Ids before paths.** Project id: `PROJECT_ID` (`project-store.mjs`) and in the list. Flow id: `^[a-z0-9-]{1,80}$`. Session id: `^[A-Za-z0-9_-]{1,100}$`.
- **Everything read from a file is escaped where it is drawn**, in text and inside attributes.
- **Reads only.** Every new route answers GET and HEAD; anything else is 405 with `allow: GET, HEAD`.
- **The shared transcript scan is never called with an empty set of worktree names** (`lens-routes.mjs scanWith`). When no worktree name is known a scan answers `null` and the pages say `The steps cannot be read right now.`
- **Constants, not settings:** 200 steps a page (`STEPS_PAGE`), 500 kept (`KEPT_STEPS`, lockstep with `FEED_MAX_EVENTS`), 256 KB a raw line (`RAW_MAX`), 80 characters a phone label (`PHONE_LABEL_MAX`), 50 flows (`FLOWS_MAX`), steps asked every 5 seconds on the PC.
- **House copy rule (`test/copy.test.mjs`):** no page defines its own relative-time helper. The PC uses `window.Shell.ago(iso, now)` for an age and `window.AllProjects.clock(iso)` for a clock time; the phone uses `window.PhoneState.when` and `window.PhoneState.clock`.
- **`package.json` `checkList`** is ONE long line of `node --check <file>` joined by ` && `, and must still END with `node --check public/glow.js`. Never print package.json. Add a new `.mjs` or `.js` file with the helper the dispatch names: `NAME=<file> py -3 <helper path>` (it is the snippet of Part 1, Task 1, Step 6). Then `node --test test/check-list.test.mjs && node tools/check.mjs`.
- **Line endings:** the working tree is CRLF (`core.autocrlf=true`). Never use `sed -i`. Edit with the editor tools.
- **Never touch the running dashboard** (ports 4317 and 4318, the main checkout). A manual check uses its own server on port 4319 with scratch data (Task 9).
- **Commits:** the controller commits, never a subagent. Leave the work unstaged. Subjects are plain-English sentences. No double quote and no apostrophe anywhere in a commit message. No attribution lines of any kind.
- **Comments** explain why, in the house style of the file being edited (see `project-lens.mjs`, `lens-routes.mjs`).
- **Run one test file:** `node --test test/<name>.test.mjs`. **Whole suite** (about 70 s): `node --test --test-reporter=tap test/*.test.mjs 2>&1 | grep -E "^not ok|^# (pass|fail)"`. **Syntax check:** `node tools/check.mjs`.

## Decisions made while planning (they change the spec; Task 9 writes them into it)

1. **A step scan is not dropped after 2 minutes** (spec section 8). The scan is the ONE cached scan per file that the Agents page, solo walkthroughs and the All projects round share. Dropping it would make the next reader read the whole file again and would restart the step numbers under an open page. It is kept like every other scan, until the server restarts.
2. **A raw line that can no longer be read answers 410** with `This step can no longer be read.`; a session or flow that is not in the project answers 404 with `Not found in this project.`
3. **The latest line of a card now reads like a step**: `Ran: git status`, `Read: server.mjs` (`lens-steps.mjs actionLabel`), where Part 1 wrote the tool name and its description. This also gives a Read with an offset its file name.
4. **A session that has ended** is found the way the Agents page finds one (`subagents.mjs sessionFile`, by the project's folder match), and never when the id is a live session of another project.
5. **The phone asks for steps at its own summary pace**, not every 5 seconds, and has no Load earlier: the phone's read limit is shared by all its tabs.
6. **A flow's agent links to its steps only when a live session of the project has exactly that name** (case ignored). The lens cannot use the watched project's label rules.

## File Structure

| File | Responsibility |
| --- | --- |
| `transcripts.mjs` (modify) | The feed remembers each event's line position (`feed.where`), and `lineOf(scan, seq)` reads it. In memory only |
| `lens-steps.mjs` (new) | PURE. One feed event as a PC step (`stepOf`) or a phone step (`phoneStep`), the action label, and one page of a feed (`pageOf`) |
| `lens-flows.mjs` (new) | PURE. A flow as a list row (`flowRow`), the list of level 2 (`flowsList`) and one flow for level 3a (`flowDetail`) |
| `lens-raw.mjs` (new) | Reads ONE line of a session file by its position, read-only, cut at 256 KB |
| `project-lens.mjs` (modify) | New readers `agents()`, `steps()`, `rawLine()`; `latest()` uses the action label |
| `lens-zoom-routes.mjs` (new) | `GET /api/lens/<projectId>/{flows,flow,agents,steps,raw}` and the two reads the phone uses |
| `server.mjs` (modify) | Builds the route, answers it, hands the phone its two reads |
| `public/project-zoom.js` (new) | Levels 2, 3a, 3b and 4: pure markup, then the live half |
| `public/project-zoom.css` (new) | Their styles |
| `public/shell.js`, `public/index.html`, `public/all-projects.js` (modify) | The zoom addresses, the files, and a card's name as the way in |
| `phone-projects.mjs`, `phone-actions.mjs`, `phone-server.mjs`, `phone-wiring.mjs` (modify) | The `project` and `steps` actions and their two GET routes |
| `public/phone-zoom.js` (new) | The phone's one-project view and steps view: pure markup and the live half |
| `public/phone-projects.js`, `public/phone-app.js`, `public/phone.html`, `public/phone.css` (modify) | Look inside on a card, and the hooks for the new views |
| `README.md`, the spec (modify) | The feature, its limits, the decisions above |

---

### Task 1: The feed remembers where each step's line is

**Files:**
- Modify: `transcripts.mjs` (`newScan`, `readNew`, `handleLine`, `pushEvent`, `noteFeed`; new export `lineOf`)
- Test: `test/transcript-lines.test.mjs` (new)

**Interfaces:**
- Consumes: nothing new.
- Produces: `lineOf(scan, seq) -> { call: { pos, len }, result: { pos, len } | null } | null`. `pos` is the byte position of the line in the session file and `len` its length in bytes, without the newline. `null` when the feed no longer keeps the event. The returned object is a copy.
- ⚠️ This is the ONE change to shared code. No feed event gains a field: positions live in `scan.feed.where` (a Map from an event's `seq`), so no existing answer changes.

- [ ] **Step 1: Write the failing test**

Create `test/transcript-lines.test.mjs`:

```js
// Tests for the line positions transcripts.mjs keeps beside its activity feed (lineOf): where in the session file
// the line of a step is, so the zoom path can show the raw line behind it (spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 4, level 4). Temp files only.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const { feedSince, lineOf, scanTranscript } = await import('../transcripts.mjs')
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'transcript-lines-test-'))
after(() => fs.rmSync(TMP, { recursive: true, force: true }))

const T = '2026-12-23T04:00:00.000Z'
const said = text => ({ type: 'assistant', timestamp: T, message: { content: [{ type: 'text', text }] } })
const call = (id, command) => ({ type: 'assistant', timestamp: T, message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } })
const result = (id, text) => ({ type: 'user', timestamp: T, message: { content: [{ type: 'tool_result', tool_use_id: id, content: text }] } })
const asked = text => ({ type: 'user', timestamp: T, message: { content: text } })
const write = (name, records, eol = '\n') => {
  const file = path.join(TMP, name)
  fs.writeFileSync(file, records.map(r => JSON.stringify(r) + eol).join(''))
  return file
}
/** The record the file holds at a position: exactly those bytes, parsed. */
const at = (file, w) => {
  const b = Buffer.alloc(w.len)
  const fd = fs.openSync(file, 'r')
  fs.readSync(fd, b, 0, w.len, w.pos)
  fs.closeSync(fd)
  return JSON.parse(b.toString('utf8'))
}

test('every step remembers the line it was built from, and an action also the line of its result', async () => {
  const records = [asked('Fix the bug'), said('Looking at it'), call('t1', 'git status'), result('t1', 'clean')]
  const file = write('a.jsonl', records)
  const scan = await scanTranscript(file, '', null)
  assert.deepEqual(scan.feed.events.map(e => e.kind), ['user', 'text', 'tool'])
  const [u, s, c] = scan.feed.events
  assert.deepEqual(at(file, lineOf(scan, u.seq).call), records[0])
  assert.equal(lineOf(scan, u.seq).result, null)
  assert.deepEqual(at(file, lineOf(scan, s.seq).call), records[1])
  assert.deepEqual(at(file, lineOf(scan, c.seq).call), records[2])
  assert.deepEqual(at(file, lineOf(scan, c.seq).result), records[3])
})

test('positions are bytes, so text that is not ASCII does not shift a later line; a CRLF file reads the same', async () => {
  const records = [said('héllo ✓ 你好'), call('t1', 'echo ✓'), result('t1', 'ünïcode'), said('after')]
  for (const [name, eol] of [['lf.jsonl', '\n'], ['crlf.jsonl', '\r\n']]) {
    const file = write(name, records, eol)
    const scan = await scanTranscript(file, '', null)
    const [a, b, c] = scan.feed.events
    assert.deepEqual(at(file, lineOf(scan, a.seq).call), records[0], name)
    assert.deepEqual(at(file, lineOf(scan, b.seq).call), records[1], name)
    assert.deepEqual(at(file, lineOf(scan, b.seq).result), records[2], name)
    assert.deepEqual(at(file, lineOf(scan, c.seq).call), records[3], name)
  }
})

test('a result that arrives in a later read, and a line that was half written at the first read, are placed right', async () => {
  const file = path.join(TMP, 'grow.jsonl')
  const second = JSON.stringify(said('still running'))
  fs.writeFileSync(file, `${JSON.stringify(call('t1', 'npm test'))}\n${second.slice(0, 20)}`) // the second line is not finished yet
  let scan = await scanTranscript(file, '', null)
  assert.equal(scan.feed.events.length, 1)
  assert.equal(lineOf(scan, 1).result, null)
  fs.appendFileSync(file, `${second.slice(20)}\n${JSON.stringify(result('t1', 'ok'))}\n`)
  scan = await scanTranscript(file, '', null)
  const [c, s] = scan.feed.events
  assert.deepEqual(at(file, lineOf(scan, c.seq).call), call('t1', 'npm test'))
  assert.deepEqual(at(file, lineOf(scan, c.seq).result), result('t1', 'ok'))
  assert.deepEqual(at(file, lineOf(scan, s.seq).call), said('still running'))
})

test('a step the feed has dropped has no line any more, and the positions never outgrow the feed', async () => {
  const file = write('long.jsonl', Array.from({ length: 505 }, (_, i) => said(`line ${i + 1}`)))
  const scan = await scanTranscript(file, '', null)
  assert.equal(scan.feed.events.length, 500)
  assert.equal(scan.feed.where.size, 500)
  assert.equal(lineOf(scan, 5), null)
  assert.deepEqual(at(file, lineOf(scan, 505).call), said('line 505'))
  assert.equal(lineOf(scan, 9999), null)
  assert.equal(lineOf(null, 1), null)
})

test('IN MEMORY ONLY: no event carries a position, so no answer built from the feed can send one', async () => {
  const file = write('plain.jsonl', [call('t1', 'ls'), result('t1', 'a')])
  const scan = await scanTranscript(file, '', null)
  const sent = JSON.stringify(feedSince(scan, 0))
  assert.ok(!/"pos"|"len"|"where"|"line"/.test(sent), sent)
  const copy = lineOf(scan, 1)
  copy.call.pos = -1
  assert.notEqual(lineOf(scan, 1).call.pos, -1) // a copy: a caller cannot move the kept position
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/transcript-lines.test.mjs`
Expected: FAIL. `lineOf` is not exported (`lineOf is not a function`).

- [ ] **Step 3: Implement**

All five edits are in `transcripts.mjs`.

(a) In `newScan()`, the feed gains two fields. Replace the line
`    feed: { events: [], seq: 0, byToolId: new Map() },`
with:

```js
    // `where`: an event's seq -> the position of the line it was built from, and of its result line (lineOf).
    // `line`: the position of the line being handled right now, set by handleLine around noteFeed.
    // ⚠️ IN MEMORY ONLY and never on an event: every answer built from feed.events stays exactly as it was.
    feed: { events: [], seq: 0, byToolId: new Map(), where: new Map(), line: null },
```

(b) In `readNew`, hand each line its position. Replace the line
`      handleLine(buf.toString('utf8', start, nl), scan, ownCwd, knownTrees, lineStartPos >= scan.feedFrom)`
with:

```js
      handleLine(buf.toString('utf8', start, nl), scan, ownCwd, knownTrees, lineStartPos >= scan.feedFrom, { pos: lineStartPos, len: nl - start })
```

(c) `handleLine` takes the position and sets it around `noteFeed`. Change its signature to
`function handleLine(line, scan, ownCwd, knownTrees, inFeed, at = null) {` and replace its last line
`  if (inFeed) noteFeed(rec, scan.feed)` with:

```js
  if (!inFeed) return
  scan.feed.line = at // every event this line makes is placed at it (pushEvent), and a result it carries too (noteFeed)
  try {
    noteFeed(rec, scan.feed)
  } finally {
    scan.feed.line = null
  }
```

(d) `pushEvent` places the event and forgets a dropped one. Replace the whole function with:

```js
function pushEvent(feed, ev) {
  ev.seq = ++feed.seq
  ev.upd = ev.seq
  feed.events.push(ev)
  if (feed.line) feed.where.set(ev.seq, { call: feed.line, result: null })
  if (feed.events.length > FEED_MAX_EVENTS) {
    const dropped = feed.events.shift()
    if (dropped.toolId) feed.byToolId.delete(dropped.toolId)
    feed.where.delete(dropped.seq)
  }
}
```

(e) In `noteFeed`, the `tool_result` branch records the result's line. After the line `      ev.upd = ++feed.seq` add:

```js
      const placed = feed.where.get(ev.seq)
      if (placed && feed.line) placed.result = feed.line
```

(f) Below `feedSince`, add the export:

```js
/**
 * Where the session file holds the line a feed event was built from, and the line of its result when one arrived:
 * { call: { pos, len }, result: { pos, len } | null }, in bytes, the newline not counted. null when the feed no
 * longer keeps the event. A COPY, so a caller cannot move a kept position. Read by lens-raw.mjs readLine, which
 * checks that those bytes are still one whole JSON line before it shows them.
 */
export function lineOf(scan, seq) {
  const w = scan?.feed?.where?.get(seq)
  return w ? { call: { ...w.call }, result: w.result ? { ...w.result } : null } : null
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test test/transcript-lines.test.mjs test/session-model.test.mjs test/solo-watch.test.mjs test/since.test.mjs test/subagents.test.mjs`
Expected: PASS, 0 fail (the four existing files read the same feed and must not change).

- [ ] **Step 5: Leave the work unstaged for the controller**

The controller commits: `git add transcripts.mjs test/transcript-lines.test.mjs` with the subject
`Remember where in the session file each step of the feed came from`.

---

### Task 2: The pure shapes: a step, a page of steps, a flow row and one flow

**Files:**
- Create: `lens-steps.mjs`, `lens-flows.mjs`
- Test: `test/lens-steps.test.mjs`, `test/lens-flows.test.mjs` (new)
- Modify: `package.json` (`checkList`, two files, with the helper)

**Interfaces:**
- Consumes: `doneTime`, `openAsks`, `weekDays` from `project-summary.mjs`; `localDay` from `token-usage.mjs`. A feed event as `transcripts.mjs` builds it: `{ seq, upd, t, kind: 'tool' | 'text' | 'user' | 'msg-in', tool?, command?, file?, summary?, to?, text?, from?, result?, isError?, doneAt? }`.
- Produces, from `lens-steps.mjs`:
  - `STEPS_PAGE = 200`, `KEPT_STEPS = 500`, `PHONE_LABEL_MAX = 80`, `PHONE_TEXT_MAX = 1000`
  - `actionLabel(event) -> string` (`Ran: git status`, `Read: server.mjs`)
  - `stepOf(event) -> step | null` where a step is `{ seq, upd, t, kind: 'action', label, result: string | null, failed, running }` or `{ seq, upd, t, kind: 'said' | 'asked', text }` or `{ seq, upd, t, kind: 'message', from, text }`
  - `phoneStep(event) -> step | null`: the same, but an action is `{ seq, upd, t, kind: 'action', label, failed, running }` with NO `result`, the label cut to 80 and a text to 1000
  - `pageOf(events, { since?, before?, limit? }, make = stepOf) -> { steps, earliest, more, first }`
- Produces, from `lens-flows.mjs`:
  - `FLOWS_MAX = 50`
  - `flowRow(flow) -> { id, title, status, agent, solo, createdAt, updatedAt, asks, steps: { done, total }, pr: { url, number, state } | null }`
  - `flowsList(flows, now, max = FLOWS_MAX) -> { open: row[], done: row[], left }`
  - `flowDetail(flow, sessions) -> row plus { why, tickets, archived, nodes, story, summary, hasPage, shots, agentSession }`

- [ ] **Step 1: Write the failing tests**

Create `test/lens-steps.test.mjs`:

```js
// Tests for lens-steps.mjs: one feed event as a step of the zoom pages, in the PC form and in the phone form, and
// one page of a feed (spec docs/superpowers/specs/2026-12-23-all-projects-design.md, sections 4 and 6). Pure.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const S = await import('../lens-steps.mjs')
const HERE = path.dirname(fileURLToPath(import.meta.url))
const T = '2026-12-23T04:00:00.000Z'
const tool = (seq, extra) => ({ seq, upd: seq, t: T, kind: 'tool', ...extra })

test('an action is named by what it did, in a few words', () => {
  const label = extra => S.actionLabel({ kind: 'tool', ...extra })
  assert.equal(label({ tool: 'Bash', command: 'git status\ngit log', summary: 'Check the branch' }), 'Ran: git status')
  assert.equal(label({ tool: 'PowerShell', command: '', summary: 'List the files' }), 'Ran: List the files')
  assert.equal(label({ tool: 'Read', file: 'C:\\repo\\server.mjs', summary: 'from line 40' }), 'Read: server.mjs')
  assert.equal(label({ tool: 'Edit', file: '/repo/src/a.js' }), 'Changed: a.js')
  assert.equal(label({ tool: 'MultiEdit', file: '/repo/src/b.js' }), 'Changed: b.js')
  assert.equal(label({ tool: 'NotebookEdit', file: '/repo/n.ipynb' }), 'Changed: n.ipynb')
  assert.equal(label({ tool: 'Write', file: '/repo/new.md' }), 'Wrote: new.md')
  assert.equal(label({ tool: 'Grep', summary: 'TODO in src' }), 'Searched: TODO in src')
  assert.equal(label({ tool: 'Glob', summary: '**/*.mjs' }), 'Listed: **/*.mjs')
  assert.equal(label({ tool: 'Agent', summary: 'Write the tests' }), 'Started a subagent: Write the tests')
  assert.equal(label({ tool: 'Task', summary: '' }), 'Started a subagent: a task')
  assert.equal(label({ tool: 'SendMessage', to: 'Agent 2' }), 'Messaged: Agent 2')
  assert.equal(label({ tool: 'SubagentHandback' }), 'Reported to its parent')
  assert.equal(label({ tool: 'WebFetch', summary: '{"url":"https://x"}' }), 'Used: WebFetch')
  assert.equal(label({ tool: 'Read' }), 'Read: a file')
  assert.equal(label(null), 'Used: a tool')
})

test('a PC step: an action with a short result, the words of the agent, a request, a message', () => {
  assert.deepEqual(S.stepOf(tool(2, { upd: 4, tool: 'Bash', command: 'npm test', result: '\n 12 passing \nmore lines', doneAt: T })), {
    seq: 2, upd: 4, t: T, kind: 'action', label: 'Ran: npm test', result: '12 passing', failed: false, running: false,
  })
  assert.deepEqual(S.stepOf(tool(3, { tool: 'Bash', command: 'sleep 9' })), { seq: 3, upd: 3, t: T, kind: 'action', label: 'Ran: sleep 9', result: null, failed: false, running: true })
  assert.equal(S.stepOf(tool(4, { tool: 'Bash', command: 'x', result: 'boom', isError: true, doneAt: T })).failed, true)
  assert.deepEqual(S.stepOf({ seq: 5, upd: 5, t: T, kind: 'text', text: '  All green  ' }), { seq: 5, upd: 5, t: T, kind: 'said', text: 'All green' })
  assert.deepEqual(S.stepOf({ seq: 6, upd: 6, t: T, kind: 'user', text: 'Fix it' }), { seq: 6, upd: 6, t: T, kind: 'asked', text: 'Fix it' })
  assert.deepEqual(S.stepOf({ seq: 7, upd: 7, t: 'soon', kind: 'msg-in', from: 'Master', text: 'Go' }), { seq: 7, upd: 7, t: null, kind: 'message', from: 'Master', text: 'Go' })
})

test('long text is cut: a label to 160, a result to 300, words to 4000', () => {
  const long = S.stepOf(tool(1, { tool: 'Bash', command: 'x'.repeat(500), result: 'y'.repeat(900), doneAt: T }))
  assert.equal(long.label.length, 160)
  assert.equal(long.result.length, 300)
  assert.equal(S.stepOf({ seq: 2, upd: 2, t: T, kind: 'text', text: 'z'.repeat(5000) }).text.length, 4000)
})

test('THE PHONE FORM: an action is its label only, cut to 80; never a result, whatever the event holds', () => {
  const ev = tool(2, { tool: 'Bash', command: `echo ${'x'.repeat(200)}`, result: 'SECRET-RESULT', isError: true, doneAt: T, edits: [{ old: 'SECRET-OLD', new: 'SECRET-NEW' }], content: 'SECRET-CONTENT' })
  const got = S.phoneStep(ev)
  assert.deepEqual(Object.keys(got).sort(), ['failed', 'kind', 'label', 'running', 'seq', 't', 'upd'])
  assert.equal(got.label.length, S.PHONE_LABEL_MAX)
  assert.equal(got.failed, true)
  assert.ok(!JSON.stringify(got).includes('SECRET'))
  assert.equal(S.phoneStep({ seq: 3, upd: 3, t: T, kind: 'text', text: 'w'.repeat(3000) }).text.length, S.PHONE_TEXT_MAX)
  assert.deepEqual(S.phoneStep({ seq: 4, upd: 4, t: T, kind: 'msg-in', from: 'Master', text: 'Go' }), { seq: 4, upd: 4, t: T, kind: 'message', from: 'Master', text: 'Go' })
})

test('anything that is not a feed event is no step, never a throw', () => {
  for (const bad of [null, undefined, 'x', 7, [], {}, { seq: 'a', kind: 'text' }, { seq: 1, kind: 'unknown' }]) {
    assert.equal(S.stepOf(bad), null, JSON.stringify(bad))
    assert.equal(S.phoneStep(bad), null, JSON.stringify(bad))
  }
})

test('a page of a feed: the newest 200, the page before a step, and what changed since a cursor', () => {
  const events = Array.from({ length: 500 }, (_, i) => ({ seq: i + 1, upd: i + 1, t: T, kind: 'text', text: `s${i + 1}` }))
  events[9].upd = 600 // step 10 changed after the cursor (its result arrived)
  const newest = S.pageOf(events)
  assert.equal(newest.steps.length, 200)
  assert.deepEqual([newest.steps[0].seq, newest.steps.at(-1).seq, newest.earliest, newest.more, newest.first], [301, 500, 301, true, 1])
  const earlier = S.pageOf(events, { before: 301 })
  assert.deepEqual([earlier.steps[0].seq, earlier.steps.at(-1).seq, earlier.more], [101, 300, true])
  const oldest = S.pageOf(events, { before: 101 })
  assert.deepEqual([oldest.steps[0].seq, oldest.steps.at(-1).seq, oldest.more], [1, 100, false])
  assert.deepEqual(S.pageOf(events, { since: 499 }).steps.map(s => s.seq), [10, 500])
  assert.deepEqual(S.pageOf(events, { since: 600 }).steps, [])
  assert.equal(S.pageOf(events, { limit: 3 }).steps.length, 3)
  assert.deepEqual(S.pageOf(events, {}, S.phoneStep).steps[0], { seq: 301, upd: 301, t: T, kind: 'said', text: 's301' })
})

test('a page of nothing, or of junk, is an empty page', () => {
  for (const bad of [null, undefined, 'x', {}, [null, 'x', {}, { seq: 'a' }]]) {
    assert.deepEqual(S.pageOf(bad), { steps: [], earliest: null, more: false, first: null })
  }
  assert.equal(S.pageOf([{ seq: 1, upd: 1, kind: 'text', text: 'a' }], { since: 'x', before: -4, limit: 0 }).steps.length, 1)
})

test('LOCKSTEP: KEPT_STEPS is the number of events transcripts.mjs keeps', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'transcripts.mjs'), 'utf8')
  assert.equal(Number(/const FEED_MAX_EVENTS = (\d+)/.exec(src)[1]), S.KEPT_STEPS)
  assert.equal(S.STEPS_PAGE, 200)
})
```

Create `test/lens-flows.test.mjs`:

```js
// Tests for lens-flows.mjs: a flow of ANY project as the zoom pages show it: a list row, the list of one project
// and one flow (spec docs/superpowers/specs/2026-12-23-all-projects-design.md, section 4, levels 2 and 3a). Pure.

import { test } from 'node:test'
import assert from 'node:assert/strict'

const F = await import('../lens-flows.mjs')
const NOW = new Date(2026, 11, 23, 12).getTime()
const iso = ms => new Date(ms).toISOString()
const DAY = 86_400_000
const flow = (id, extra = {}) => ({
  id, title: `Flow ${id}`, agent: 'Agent 2', status: 'open', createdAt: iso(NOW - 3 * DAY), updatedAt: iso(NOW - 3600_000),
  nodes: [
    { id: 'n1', type: 'step', title: 'Write the code', status: 'done' },
    { id: 'n2', type: 'check', title: 'Run the tests', status: 'doing' },
    { id: 'n3', type: 'ask', title: 'Ship it <now>?', kind: 'yesno', answer: null },
    { id: 'n4', type: 'ask', title: 'Which name?', kind: 'text', answer: 'Zoom' },
    { id: 'n5', type: 'note', title: 'Careful with the cache' },
  ],
  ...extra,
})

test('a row: the counts of a flow, never its content', () => {
  assert.deepEqual(F.flowRow(flow('a', { output: { pr: { url: 'https://github.com/x/y/pull/7', number: 7, state: 'open', openedAt: iso(NOW) } } })), {
    id: 'a', title: 'Flow a', status: 'open', agent: 'Agent 2', solo: false, createdAt: iso(NOW - 3 * DAY), updatedAt: iso(NOW - 3600_000),
    asks: 1, steps: { done: 1, total: 2 }, pr: { url: 'https://github.com/x/y/pull/7', number: 7, state: 'open' },
  })
  assert.equal(F.flowRow(flow('s', { solo: { sessionId: 'x' } })).solo, true)
  assert.equal(F.flowRow(flow('d', { status: 'done' })).asks, 0) // a finished flow asks nothing
  assert.equal(F.flowRow(flow('p', { output: { pr: { url: 'javascript:alert(1)' } } })).pr, null) // only an https link is a link
  assert.equal(F.flowRow(flow('t', { title: 'x'.repeat(500) })).title.length, 200)
})

test('the list of one project: open flows first, then those finished in the last 7 local days, newest first', () => {
  const flows = [
    flow('open-1'),
    flow('blocked-1', { status: 'blocked' }),
    flow('done-today', { status: 'done', updatedAt: iso(NOW - 3600_000) }),
    flow('done-5-days', { status: 'done', updatedAt: iso(NOW - 5 * DAY) }),
    flow('done-9-days', { status: 'done', updatedAt: iso(NOW - 9 * DAY) }),
    flow('dropped', { status: 'dropped' }),
    flow('archived', { archivedAt: iso(NOW) }),
    flow('solo-1', { solo: { sessionId: 'x' } }),
  ]
  const got = F.flowsList(flows, NOW)
  assert.deepEqual(got.open.map(f => f.id), ['open-1', 'blocked-1', 'solo-1'])
  assert.deepEqual(got.done.map(f => f.id), ['done-today', 'done-5-days'])
  assert.equal(got.left, 0)
})

test('the list holds at most 50, open ones first, and says how many were left out', () => {
  const many = [...Array.from({ length: 48 }, (_, i) => flow(`o${i}`)), ...Array.from({ length: 5 }, (_, i) => flow(`d${i}`, { status: 'done' }))]
  const got = F.flowsList(many, NOW)
  assert.equal(got.open.length, 48)
  assert.equal(got.done.length, 2)
  assert.equal(got.left, 3)
  const tooMany = F.flowsList(Array.from({ length: 60 }, (_, i) => flow(`o${i}`)), NOW)
  assert.deepEqual([tooMany.open.length, tooMany.done.length, tooMany.left], [50, 0, 10])
})

test('one flow: its steps with their state, its questions with any answer, its story, its summary', () => {
  const got = F.flowDetail(flow('a', {
    why: 'Because <it> matters', tickets: ['FLIN-1', 7],
    output: { story: [{ id: 's1', who: 'Agent 2', did: 'Wrote the route', why: 'It was missing' }], summary: 'All <done>', page: { title: 'P', bytes: 10, at: iso(NOW), by: 'Agent 2' }, result: [{ ref: 'a/1.png' }, { ref: 'a/2.png' }] },
  }), [{ sessionId: 'sess-9', name: 'agent 2' }, { sessionId: 'sess-1', name: 'Agent 1' }])
  assert.equal(got.id, 'a')
  assert.equal(got.why, 'Because <it> matters')
  assert.deepEqual(got.tickets, ['FLIN-1'])
  assert.deepEqual(got.nodes, [
    { id: 'n1', type: 'step', title: 'Write the code', status: 'done' },
    { id: 'n2', type: 'check', title: 'Run the tests', status: 'doing' },
    { id: 'n3', type: 'ask', title: 'Ship it <now>?', status: null, answer: null },
    { id: 'n4', type: 'ask', title: 'Which name?', status: null, answer: 'Zoom' },
    { id: 'n5', type: 'note', title: 'Careful with the cache', status: null },
  ])
  assert.deepEqual(got.story, [{ who: 'Agent 2', did: 'Wrote the route', why: 'It was missing' }])
  assert.equal(got.summary, 'All <done>')
  assert.deepEqual([got.hasPage, got.shots, got.archived], [true, 2, false])
  assert.equal(got.agentSession, 'sess-9') // the live session with exactly the flow agent name, case ignored
  assert.equal(F.flowDetail(flow('b'), [{ sessionId: 's', name: 'Agent 22' }]).agentSession, null)
  assert.equal(F.flowDetail(flow('c'), []).agentSession, null)
  assert.deepEqual([F.flowDetail(flow('d')).hasPage, F.flowDetail(flow('d')).shots, F.flowDetail(flow('d')).summary], [false, 0, ''])
})

test('junk is safe: no flow, no nodes, text where a list should be', () => {
  assert.deepEqual(F.flowsList(null, NOW), { open: [], done: [], left: 0 })
  assert.deepEqual(F.flowsList(['x', null, 7], NOW), { open: [], done: [], left: 0 })
  const got = F.flowDetail({ id: 'x', title: 'T', agent: 'A', status: 'open', nodes: 'no', output: 'no', tickets: 'no' }, 'no')
  assert.deepEqual([got.nodes, got.story, got.tickets, got.pr, got.agentSession], [[], [], [], null, null])
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test test/lens-steps.test.mjs test/lens-flows.test.mjs`
Expected: FAIL, both with `Cannot find module`.

- [ ] **Step 3: Write `lens-steps.mjs`**

```js
// The steps of ONE agent as the zoom pages show them (lens-zoom-routes.mjs, project-lens.mjs steps), made from the
// events of a session's activity feed (transcripts.mjs). Spec:
// docs/superpowers/specs/2026-12-23-all-projects-design.md, sections 4 (level 3b) and 6 (the phone).
//
// PURE: no file, no clock, no project. Whatever it is handed, it answers a step or null, never a throw.
//
//   actionLabel(event)   what an action did, in a few words: `Ran: git status`, `Read: server.mjs`
//   stepOf(event)        the PC form: an action with a SHORT result, or the words of the agent, a request, a message
//   phoneStep(event)     the PHONE form: the same, but an action is its label ONLY
//   pageOf(events, { since?, before?, limit? }, make?)   one page of a feed
//
// ⚠️ THE PHONE NEVER GETS A RESULT. phoneStep builds a new object from named fields and never copies the event, so a
// result, a file's content or an edit cannot ride along. The phone's standing rule: it shows written words, never
// results (spec section 6). test/lens-steps.test.mjs holds it.
// ⚠️ MUST CHANGE IN LOCKSTEP: KEPT_STEPS is transcripts.mjs FEED_MAX_EVENTS (the test reads both).

/** How many steps one page of the PC holds, and one answer to the phone. */
export const STEPS_PAGE = 200
/** How many steps the feed keeps at all; past them the page says Earlier steps are not kept. */
export const KEPT_STEPS = 500
export const PHONE_LABEL_MAX = 80
export const PHONE_TEXT_MAX = 1000
const LABEL_MAX = 160
const RESULT_MAX = 300
const TEXT_MAX = 4000
const NAME_MAX = 60

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const whole = v => (Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0)
const flat = s => String(s ?? '').replace(/\s+/g, ' ').trim()
/** One line, cut. */
const cut = (s, max) => {
  const t = flat(s)
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`
}
/** Text that keeps its lines, cut. */
const clip = (s, max) => {
  const t = String(s ?? '').trim()
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`
}
const base = file => String(file ?? '').split(/[\\/]/).filter(Boolean).pop() || ''
const firstLine = s => String(s ?? '').split(/\r?\n/).map(l => l.trim()).find(Boolean) || ''
const timeText = t => (typeof t === 'string' && !Number.isNaN(Date.parse(t)) ? t : null)

/** What an action did, in a few words. A file is named by its last part: the folder is in the raw line. */
export function actionLabel(ev) {
  const tool = String(ev?.tool ?? '')
  switch (tool) {
    case 'Bash':
    case 'PowerShell':
      return `Ran: ${firstLine(ev.command) || flat(ev.summary) || tool}`
    case 'Read':
      return `Read: ${base(ev.file) || 'a file'}`
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return `Changed: ${base(ev.file) || 'a file'}`
    case 'Write':
      return `Wrote: ${base(ev.file) || 'a file'}`
    case 'Grep':
      return `Searched: ${flat(ev.summary)}`
    case 'Glob':
      return `Listed: ${flat(ev.summary)}`
    case 'Agent':
    case 'Task':
      return `Started a subagent: ${flat(ev.summary) || 'a task'}`
    case 'SendMessage':
      return `Messaged: ${flat(ev.to) || 'another agent'}`
    case 'SubagentHandback':
      return 'Reported to its parent'
    default:
      return `Used: ${tool || 'a tool'}` // never its input: an unknown tool's input can be anything
  }
}

const head = ev => ({ seq: ev.seq, upd: Number.isSafeInteger(ev.upd) ? ev.upd : ev.seq, t: timeText(ev.t) })
const finished = ev => !!ev.doneAt || ev.result !== undefined
const isEvent = ev => isObj(ev) && Number.isSafeInteger(ev.seq)

/** The PC form of one feed event; null for anything that is not one. */
export function stepOf(ev) {
  if (!isEvent(ev)) return null
  switch (ev.kind) {
    case 'tool':
      return { ...head(ev), kind: 'action', label: cut(actionLabel(ev), LABEL_MAX), result: finished(ev) ? cut(firstLine(ev.result), RESULT_MAX) : null, failed: ev.isError === true, running: !finished(ev) }
    case 'text':
      return { ...head(ev), kind: 'said', text: clip(ev.text, TEXT_MAX) }
    case 'user':
      return { ...head(ev), kind: 'asked', text: clip(ev.text, TEXT_MAX) }
    case 'msg-in':
      return { ...head(ev), kind: 'message', from: cut(ev.from, NAME_MAX), text: clip(ev.text, TEXT_MAX) }
    default:
      return null
  }
}

/** The PHONE form: an action is its label only. ⚠️ Built field by field: nothing of the event is copied. */
export function phoneStep(ev) {
  if (!isEvent(ev)) return null
  switch (ev.kind) {
    case 'tool':
      return { ...head(ev), kind: 'action', label: cut(actionLabel(ev), PHONE_LABEL_MAX), failed: ev.isError === true, running: !finished(ev) }
    case 'text':
      return { ...head(ev), kind: 'said', text: clip(ev.text, PHONE_TEXT_MAX) }
    case 'user':
      return { ...head(ev), kind: 'asked', text: clip(ev.text, PHONE_TEXT_MAX) }
    case 'msg-in':
      return { ...head(ev), kind: 'message', from: cut(ev.from, NAME_MAX), text: clip(ev.text, PHONE_TEXT_MAX) }
    default:
      return null
  }
}

/**
 * One page of a feed, oldest first:
 * - `before` (a seq): the page that ends just before that step (Load earlier);
 * - else `since` (a cursor): every step added or CHANGED after it (an action is changed when its result arrives);
 * - else the newest page.
 * `earliest` is the seq of the first step picked, `first` the seq of the first step the feed still keeps, and `more`
 * says there are kept steps before this page.
 */
export function pageOf(events, { since = 0, before = 0, limit = STEPS_PAGE } = {}, make = stepOf) {
  const all = (Array.isArray(events) ? events : []).filter(isEvent)
  const n = whole(limit) || STEPS_PAGE
  const upTo = whole(before)
  const after = whole(since)
  const pick = upTo > 0 ? all.filter(e => e.seq < upTo).slice(-n)
    : after > 0 ? all.filter(e => (Number.isSafeInteger(e.upd) ? e.upd : e.seq) > after).slice(-n)
    : all.slice(-n)
  const first = all.length ? all[0].seq : null
  return { steps: pick.map(make).filter(Boolean), earliest: pick.length ? pick[0].seq : null, more: pick.length > 0 && pick[0].seq > first, first }
}
```

- [ ] **Step 4: Write `lens-flows.mjs`**

```js
// A flow of ANY added project as the zoom pages show it (lens-zoom-routes.mjs): a row of the project page's list,
// that list, and one flow. Spec: docs/superpowers/specs/2026-12-23-all-projects-design.md, section 4 (levels 2, 3a).
//
// PURE: it is handed flows the lens already read and validated (project-lens.mjs flows, flow). Whatever it is
// handed, it answers a safe shape, never a throw.
//
//   flowRow(flow)                 the counts of one flow: never its content
//   flowsList(flows, now, max?)   { open, done, left }: open and blocked flows first, then those finished in the
//                                 last 7 local days (project-summary.mjs doneTime), at most 50 in all
//   flowDetail(flow, sessions)    one flow for level 3a: its steps with their state, its questions with any answer,
//                                 its story and summary, its pull request, and the live session of its agent
//
// ⚠️ It does NOT call flows.mjs derive: that looks words up in the WATCHED project's glossary.
// LEFT OUT ON PURPOSE (spec section 4): a flow's Page and its screenshots are not served through the lens. The
// detail only says a page exists (`hasPage`) and how many screenshots there are (`shots`).
// AN AGENT'S LINK: `agentSession` is the live session whose name is exactly the flow's agent, case ignored. The lens
// cannot use the watched project's label rules, so anything looser could link another project's agent.

import { doneTime, openAsks, weekDays } from './project-summary.mjs'
import { localDay } from './token-usage.mjs'

export const FLOWS_MAX = 50
const WORK = new Set(['step', 'check'])
const TYPES = new Set(['step', 'check', 'ask', 'note'])
const FLOW_STATUS = new Set(['open', 'done', 'blocked', 'dropped'])
const NODE_STATUS = new Set(['todo', 'doing', 'done', 'blocked', 'skipped'])

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const list = v => (Array.isArray(v) ? v.filter(isObj) : [])
const flat = s => String(s ?? '').replace(/\s+/g, ' ').trim()
const cut = (s, max) => {
  const t = flat(s)
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`
}
const clip = (s, max) => {
  const t = typeof s === 'string' ? s.trim() : ''
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`
}
const timeText = t => (typeof t === 'string' && !Number.isNaN(Date.parse(t)) ? t : null)

/** The pull request the user's Send opened, when the flow records one with an https link. */
function prOf(flow) {
  const p = isObj(flow.output) ? flow.output.pr : null
  if (!isObj(p) || typeof p.url !== 'string' || !/^https:\/\/\S+$/.test(p.url)) return null
  return { url: p.url, number: Number.isInteger(p.number) ? p.number : null, state: typeof p.state === 'string' ? p.state : null }
}

export function flowRow(flow) {
  const f = isObj(flow) ? flow : {}
  const work = list(f.nodes).filter(n => WORK.has(n.type))
  return {
    id: String(f.id ?? ''),
    title: cut(f.title, 200),
    status: FLOW_STATUS.has(f.status) ? f.status : 'open',
    agent: cut(f.agent, 60),
    solo: !!f.solo,
    createdAt: timeText(f.createdAt),
    updatedAt: timeText(f.updatedAt),
    asks: openAsks(f),
    steps: { done: work.filter(n => n.status === 'done').length, total: work.length },
    pr: prOf(f),
  }
}

export function flowsList(flows, now = Date.now(), max = FLOWS_MAX) {
  const live = list(flows).filter(f => !f.archivedAt)
  const open = live.filter(f => f.status === 'open' || f.status === 'blocked')
  const week = new Set(weekDays(now))
  const done = live
    .map(f => [f, doneTime(f)])
    .filter(([, t]) => t !== null && t <= now && week.has(localDay(t)))
    .sort((a, b) => b[1] - a[1])
    .map(([f]) => f)
  return {
    open: open.slice(0, max).map(flowRow),
    done: done.slice(0, Math.max(0, max - open.length)).map(flowRow),
    left: Math.max(0, open.length + done.length - max),
  }
}

function nodeOf(n) {
  const type = TYPES.has(n.type) ? n.type : 'note'
  const node = { id: String(n.id ?? ''), type, title: cut(n.title, 300), status: WORK.has(type) && NODE_STATUS.has(n.status) ? n.status : null }
  if (type === 'ask') node.answer = n.answer == null ? null : clip(String(n.answer), 2000)
  return node
}

export function flowDetail(flow, sessions = []) {
  const f = isObj(flow) ? flow : {}
  const out = isObj(f.output) ? f.output : {}
  const agent = flat(f.agent).toLowerCase()
  const live = agent ? list(sessions).find(s => flat(s.name).toLowerCase() === agent) : null
  return {
    ...flowRow(f),
    why: clip(f.why, 2000),
    tickets: (Array.isArray(f.tickets) ? f.tickets : []).filter(t => typeof t === 'string').slice(0, 20),
    archived: !!f.archivedAt,
    nodes: list(f.nodes).slice(0, 200).map(nodeOf),
    story: list(out.story).slice(0, 50).map(s => ({ who: cut(s.who, 60), did: clip(s.did, 500), why: clip(s.why, 500) })),
    summary: clip(out.summary, 4000),
    hasPage: isObj(out.page),
    shots: list(out.result).length,
    agentSession: live ? String(live.sessionId ?? '') || null : null,
  }
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `node --test test/lens-steps.test.mjs test/lens-flows.test.mjs`
Expected: PASS, 0 fail.

- [ ] **Step 6: Add both files to the check list**

Run the helper twice (`NAME=lens-steps.mjs`, then `NAME=lens-flows.mjs`), then:
`node --test test/check-list.test.mjs && node tools/check.mjs`
Expected: PASS, and `374 files checked.`

- [ ] **Step 7: Leave the work unstaged for the controller**

The controller commits `lens-steps.mjs lens-flows.mjs test/lens-steps.test.mjs test/lens-flows.test.mjs package.json` with the subject
`Shape one step of an agent for the PC and for the phone, and one flow for the zoom pages`.

---

### Task 3: The lens reads an agent's steps and the raw line behind a step

**Files:**
- Create: `lens-raw.mjs`
- Modify: `project-lens.mjs`
- Test: `test/lens-raw.test.mjs` (new), `test/project-lens.test.mjs` (add tests, change two expectations)
- Modify: `package.json` (`checkList`, `lens-raw.mjs`)

**Interfaces:**
- Consumes: `actionLabel`, `pageOf`, `stepOf` from `lens-steps.mjs` (Task 2). The scan a caller injects: `scan(file, cwd) -> { feed: { events, seq }, feedFrom } | null`. `where(scan, seq)` is `transcripts.mjs lineOf` (Task 1), injected.
- Produces, from `lens-raw.mjs`: `RAW_MAX = 262144`; `readLine(file, { pos, len }, { max = RAW_MAX } = {}) -> { text, cut, size } | null`.
- Produces, on the object `lensFor` returns (three new readers; `lensFor` takes three new optional deps: `where = () => null`, `ended = async () => null`, `readRaw = readLine`):
  - `agents() -> Promise<[{ sessionId, name, status: 'busy' | 'idle', startedAt, waiting, latest: { text, at } | null }]>`
  - `steps(sessionId, { since?, before?, make? }) -> Promise<null | { session: { sessionId, name, ended }, unread, steps, earliest, more, first, cursor, cutOff }>`. `null` means the session is not this project's.
  - `rawLine(sessionId, seq) -> Promise<null | { gone: true } | { gone: false, call: { text, cut, size }, result: { text, cut, size } | null }>`
- Changes: `latest()` now answers `{ agent, text, at }` with `text` from `actionLabel` (`Ran: npm test`, where Part 1 answered `Bash npm test`).

- [ ] **Step 1: Write the failing tests**

Create `test/lens-raw.test.mjs`:

```js
// Tests for lens-raw.mjs: ONE line of a session file, read by its position, for the raw line behind a step (spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 4 level 4 and section 5). Temp files only.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const { RAW_MAX, readLine } = await import('../lens-raw.mjs')
const HERE = path.dirname(fileURLToPath(import.meta.url))
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'lens-raw-test-'))
after(() => fs.rmSync(TMP, { recursive: true, force: true }))

const A = JSON.stringify({ a: 'héllo ✓' })
const B = JSON.stringify({ b: 2 })
const lenA = Buffer.byteLength(A)
const lenB = Buffer.byteLength(B)
const file = path.join(TMP, 's.jsonl')
fs.writeFileSync(file, `${A}\n${B}\n`)

test('a whole line is read back exactly, by bytes', () => {
  assert.equal(RAW_MAX, 256 * 1024)
  assert.deepEqual(readLine(file, { pos: 0, len: lenA }), { text: A, cut: false, size: lenA })
  assert.deepEqual(readLine(file, { pos: lenA + 1, len: lenB }), { text: B, cut: false, size: lenB })
})

test('bytes that are not ONE whole line are refused', () => {
  assert.equal(readLine(file, { pos: 1, len: lenA - 1 }), null) // does not start a line
  assert.equal(readLine(file, { pos: 0, len: lenA - 2 }), null) // does not end a line
  assert.equal(readLine(file, { pos: 0, len: lenA + 1 + lenB }), null) // two lines
  assert.equal(readLine(file, { pos: lenA + 1, len: lenB + 50 }), null) // past the end of the file
  for (const bad of [null, undefined, {}, { pos: -1, len: 4 }, { pos: 0.5, len: 4 }, { pos: '0', len: 4 }, { pos: 0, len: 0 }, { pos: 0, len: 1 }]) {
    assert.equal(readLine(file, bad), null, JSON.stringify(bad))
  }
})

test('a file that was replaced or removed since reads as gone', () => {
  const f = path.join(TMP, 'replaced.jsonl')
  fs.writeFileSync(f, `${A}\n${B}\n`)
  assert.ok(readLine(f, { pos: lenA + 1, len: lenB }))
  fs.writeFileSync(f, `${JSON.stringify({ other: 'content of another length' })}\n${B}\n`)
  assert.equal(readLine(f, { pos: lenA + 1, len: lenB }), null)
  fs.writeFileSync(f, 'x'.repeat(lenA) + `\n${'y'.repeat(lenB)}\n`)
  assert.equal(readLine(f, { pos: lenA + 1, len: lenB }), null) // a line, but not JSON
  assert.equal(readLine(path.join(TMP, 'missing.jsonl'), { pos: 0, len: 4 }), null)
})

test('a long line is cut at the limit and says its full size', () => {
  const long = JSON.stringify({ big: 'x'.repeat(5000) })
  const f = path.join(TMP, 'long.jsonl')
  fs.writeFileSync(f, `${A}\n${long}\n`)
  const got = readLine(f, { pos: lenA + 1, len: long.length }, { max: 1000 })
  assert.deepEqual({ cut: got.cut, size: got.size, length: got.text.length }, { cut: true, size: long.length, length: 1000 })
  assert.equal(got.text, long.slice(0, 1000))
  fs.writeFileSync(f, `${A}\n${'z'.repeat(long.length)}\n`)
  assert.equal(readLine(f, { pos: lenA + 1, len: long.length }, { max: 1000 }), null) // a long line that does not open as JSON
})

test('a CRLF file: the carriage return is not part of the text', () => {
  const f = path.join(TMP, 'crlf.jsonl')
  fs.writeFileSync(f, `${A}\r\n${B}\r\n`)
  assert.deepEqual(readLine(f, { pos: 0, len: lenA + 1 }), { text: A, cut: false, size: lenA + 1 })
})

test('READ ONLY: it opens a file for reading and names no way to change one', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'lens-raw.mjs'), 'utf8')
  const code = src.split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
  for (const word of ['writeFile', 'appendFile', 'writeSync', 'rmSync', 'unlink', 'mkdir', 'rename', 'copyFile', 'truncate', 'createWriteStream']) {
    assert.ok(!code.includes(word), `lens-raw.mjs must not name ${word}`)
  }
  assert.deepEqual(/import \{([^}]*)\} from 'node:fs'/.exec(code)[1].split(',').map(s => s.trim()).sort(), ['closeSync', 'fstatSync', 'openSync', 'readSync'])
  assert.deepEqual(code.match(/openSync\([^)]*\)/g), ["openSync(file, 'r')"])
})
```

In `test/project-lens.test.mjs`:

(a) Two expectations change, because the latest line is now an action label. In the test `the last move is the newest change among this project session files; the latest step comes from the newest one`, change `text: 'Bash npm test'` to `text: 'Ran: npm test'`. The test `a long latest step is cut to one line` stays as it is.

(b) Add at the end of the file:

```js
// ═══ Part 2: one agent's steps, and the raw line behind a step (spec section 4) ═══

const { phoneStep } = await import('../lens-steps.mjs')
const FEED = {
  seq: 4,
  events: [
    { seq: 1, upd: 1, kind: 'user', t: '2026-12-23T03:00:00.000Z', text: 'Fix it' },
    { seq: 2, upd: 4, kind: 'tool', tool: 'Bash', command: 'npm test', t: '2026-12-23T03:01:00.000Z', result: 'RESULT-TEXT\nmore', doneAt: '2026-12-23T03:02:00.000Z' },
    { seq: 3, upd: 3, kind: 'text', t: '2026-12-23T03:03:00.000Z', text: 'All green' },
  ],
}
const mainDir = path.join(CLAUDE, 'projects', 'C--Work-Main')

test('agents: each live session of the project with its latest action and whether it waits on you', async () => {
  fs.mkdirSync(mainDir, { recursive: true })
  fs.writeFileSync(path.join(mainDir, 'a.jsonl'), '{}\n')
  const live = [sess('a', 'C:/Work/Main', 'busy'), sess('nofile', 'C:/Work/Main'), sess('b', 'C:/Work/Main/packages/side')]
  const entries = { nofile: { kind: 'question', reason: 'Ship it?', at: '2026-12-23T05:00:00.000Z', size: 10, transcript: 'x.jsonl' } }
  const got = await L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, entries, readTail: () => '', scan: async () => ({ feed: FEED }) }).agents()
  assert.deepEqual(got, [
    { sessionId: 'a', name: 'Agent a', status: 'busy', startedAt: 0, waiting: false, latest: { text: 'Ran: npm test', at: Date.parse('2026-12-23T03:01:00.000Z') } },
    { sessionId: 'nofile', name: 'Agent nofile', status: 'idle', startedAt: 0, waiting: true, latest: null },
  ])
  const broken = await L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan: async () => { throw new Error('unreadable') } }).agents()
  assert.equal(broken[0].latest, null) // a scan that fails is no latest step, never a throw
})

test('steps: a live session of this project is read; one of another project, a bad id and an unknown id find nothing', async () => {
  const live = [sess('a', 'C:/Work/Main'), sess('b', 'C:/Work/Main/packages/side')]
  const asked = []
  const scan = async (file, cwd) => {
    asked.push([path.basename(file), cwd])
    return { feed: FEED, feedFrom: 0 }
  }
  const ended = async id => (id === 'old' || id === 'b' ? path.join(mainDir, `${id}.jsonl`) : null)
  const lens = L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan, ended })
  const got = await lens.steps('a')
  assert.deepEqual(got.session, { sessionId: 'a', name: 'Agent a', ended: false })
  assert.equal(got.unread, false)
  assert.deepEqual(got.steps.map(s => [s.seq, s.kind]), [[1, 'asked'], [2, 'action'], [3, 'said']])
  assert.equal(got.steps[1].result, 'RESULT-TEXT')
  assert.deepEqual([got.cursor, got.cutOff, got.more, got.earliest], [4, false, false, 1])
  assert.deepEqual((await lens.steps('a', { since: 3 })).steps.map(s => s.seq), [2]) // the action whose result came after the cursor
  assert.deepEqual((await lens.steps('a', { before: 3 })).steps.map(s => s.seq), [1, 2])
  assert.equal(await lens.steps('b'), null) // a LIVE session of another project, even where the ended lookup would find a file
  assert.equal(await lens.steps('../a'), null)
  assert.equal(await lens.steps('nobody'), null)
  assert.equal(await lens.steps(7), null)
  const old = await lens.steps('old')
  assert.deepEqual(old.session, { sessionId: 'old', name: 'Ended session', ended: true })
  assert.deepEqual(asked[0], ['a.jsonl', 'C:/Work/Main'])
  assert.deepEqual(asked.at(-1), ['old.jsonl', '']) // an ended session is scanned with the project repo; MAIN has none here
  const withRepo = L.lensFor({ ...MAIN, repo: 'C:/Work/Main' }, { root: ROOT, live, projects: PROJECTS, scan, ended })
  await withRepo.steps('old')
  assert.deepEqual(asked.at(-1), ['old.jsonl', 'C:/Work/Main'])
  const throwing = L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan, ended: async () => { throw new Error('x') } })
  assert.equal(await throwing.steps('old'), null)
})

test('steps: the phone form carries no result; a scan that answers nothing is unread; a feed that starts late is cut off', async () => {
  const live = [sess('a', 'C:/Work/Main')]
  const lens = scan => L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan })
  const phone = await lens(async () => ({ feed: FEED })).steps('a', { make: phoneStep })
  assert.ok(!JSON.stringify(phone).includes('RESULT-TEXT'), 'no result text in the phone form')
  assert.equal(phone.steps[1].label, 'Ran: npm test')
  const none = await lens(async () => null).steps('a')
  assert.deepEqual(none, { session: { sessionId: 'a', name: 'Agent a', ended: false }, unread: true, steps: [], earliest: null, more: false, first: null, cursor: 0, cutOff: false })
  assert.equal((await lens(async () => { throw new Error('x') }).steps('a')).unread, true)
  assert.equal((await lens(async () => ({ feed: FEED, feedFrom: 4096 })).steps('a')).cutOff, true)
  assert.equal((await lens(async () => ({ feed: { seq: 9, events: [{ seq: 7, upd: 7, kind: 'text', text: 'late' }] }, feedFrom: 0 })).steps('a')).cutOff, true)
})

test('rawLine: the bytes the feed remembers for a step, read from the session file; gone when they are no longer a line', async () => {
  const one = JSON.stringify({ type: 'assistant', n: 1 })
  const two = JSON.stringify({ type: 'user', n: 2 })
  fs.writeFileSync(path.join(mainDir, 'a.jsonl'), `${one}\n${two}\n`)
  const live = [sess('a', 'C:/Work/Main'), sess('b', 'C:/Work/Main/packages/side')]
  const where = (scan, seq) => (seq === 2 ? { call: { pos: 0, len: one.length }, result: { pos: one.length + 1, len: two.length } } : seq === 3 ? { call: { pos: 3, len: 5 }, result: null } : null)
  const lens = L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan: async () => ({ feed: FEED }), where })
  assert.deepEqual(await lens.rawLine('a', 2), { gone: false, call: { text: one, cut: false, size: one.length }, result: { text: two, cut: false, size: two.length } })
  assert.deepEqual(await lens.rawLine('a', 3), { gone: true }) // bytes that are not one whole line
  assert.deepEqual(await lens.rawLine('a', 1), { gone: true }) // a step the feed no longer places
  assert.equal(await lens.rawLine('b', 2), null) // another project's session
  assert.equal(await lens.rawLine('a', 0), null)
  assert.equal(await lens.rawLine('a', '2'), null)
  assert.deepEqual(await L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan: async () => null, where }).rawLine('a', 2), { gone: true })
  assert.deepEqual(await L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan: async () => { throw new Error('x') }, where }).rawLine('a', 2), { gone: true })
  // with no `where` handed in, nothing is placed: the default never guesses a position
  assert.deepEqual(await L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan: async () => ({ feed: FEED }) }).rawLine('a', 2), { gone: true })
})

test('THE LENS STILL NEVER WRITES: byte reading is in lens-raw.mjs, and the lens imports only its readLine', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'project-lens.mjs'), 'utf8')
  assert.match(src, /import \{ readLine \} from '\.\/lens-raw\.mjs'/)
  assert.doesNotMatch(src, /openSync|readSync|createReadStream/)
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test test/lens-raw.test.mjs test/project-lens.test.mjs`
Expected: FAIL. `lens-raw.test.mjs` cannot find the module; in `project-lens.test.mjs` the changed expectation and the new tests fail (`agents is not a function`).

- [ ] **Step 3: Write `lens-raw.mjs`**

```js
// ONE line of a session file, read by its position: the raw line behind a step (project-lens.mjs rawLine, the
// `raw` route of lens-zoom-routes.mjs). Spec: docs/superpowers/specs/2026-12-23-all-projects-design.md, section 4
// (level 4) and section 5.
//
//   readLine(file, { pos, len }, { max? }) -> { text, cut, size } | null
//     text   the line as the file holds it, at most `max` bytes of it (RAW_MAX, 256 KB), without its line ending
//     cut    true when the line is longer than `max`: `text` is then its first `max` bytes
//     size   the line's full length in bytes
//     null   those bytes are not ONE whole JSON line any more (the file was replaced, cut short or removed since
//            the feed placed the step), or the position is not one
//
// THE CHECKS, so a stale position never shows a slice of some other line: the byte before `pos` and the byte after
// the line are both a newline (or the file's start and end), the line opens with `{`, it holds no newline, and,
// when it is not cut, it parses as JSON. A cut line cannot be parsed, so it has the other checks only.
//
// ⚠️ READ ONLY: the file is opened with 'r' and nothing here can change a file (test/lens-raw.test.mjs).
// ⚠️ A RAW LINE CAN HOLD A SECRET: it is whatever the agent read or printed. It is served to this PC only
// (lens-zoom-routes.mjs), and there is no phone route for it.

import { closeSync, fstatSync, openSync, readSync } from 'node:fs'

export const RAW_MAX = 256 * 1024
const NEWLINE = 10
const OPEN_BRACE = 123

export function readLine(file, at, { max = RAW_MAX } = {}) {
  const pos = at?.pos
  const len = at?.len
  if (!Number.isSafeInteger(pos) || !Number.isSafeInteger(len) || pos < 0 || len < 2) return null
  let fd
  try {
    fd = openSync(file, 'r')
    const size = fstatSync(fd).size
    if (pos + len > size) return null
    const byteAt = p => {
      const one = Buffer.alloc(1)
      return readSync(fd, one, 0, 1, p) === 1 ? one[0] : -1
    }
    if (pos > 0 && byteAt(pos - 1) !== NEWLINE) return null
    if (pos + len < size && byteAt(pos + len) !== NEWLINE) return null
    const take = Math.min(len, max)
    const buf = Buffer.alloc(take)
    if (readSync(fd, buf, 0, take, pos) !== take) return null
    if (buf[0] !== OPEN_BRACE || buf.includes(NEWLINE)) return null
    const text = buf.toString('utf8')
    if (len > max) return { text, cut: true, size: len }
    JSON.parse(text) // throws when it is not one JSON value: caught below
    return { text: text.replace(/\r$/, ''), cut: false, size: len }
  } catch {
    return null
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd)
      } catch {
        /* already closed */
      }
    }
  }
}
```

- [ ] **Step 4: Change `project-lens.mjs`**

(a) In the header comment, after the `latest()` line of the reader list, add:

```js
//     agents()     each of those sessions with its latest action and whether it waits on you (a scan each: asked
//                  only when a project page is open, never by the round)
//     steps(sessionId, { since?, before?, make? })   one page of a session's steps (lens-steps.mjs pageOf); null
//                  when the session is not this project's
//     rawLine(sessionId, seq)   the line of the session file behind a step, and of its result (lens-raw.mjs)
```

and in the same comment change the first line of the signature to:

```js
//   lensFor(project, { root?, live?, projects?, entries?, readTail?, scan?, validate?, where?, ended?, readRaw? }) -> {
```

and add to the RULES list:

```js
// - A SESSION BELONGS TO ITS PROJECT: steps and rawLine look a session up among this project's own live sessions,
//   then among its ended ones (`ended`, the Agents page's own lookup). A LIVE session of another project is never
//   found, whatever a folder name matches.
```

(b) Add two imports below the existing ones (keep the `node:fs` import exactly as it is):

```js
import { readLine } from './lens-raw.mjs'
import { actionLabel, pageOf, stepOf } from './lens-steps.mjs'
```

(c) Below `msOf`, add:

```js
/** The last action a scan holds, as one line: { text, at } | null. */
function latestOf(got) {
  const events = Array.isArray(got?.feed?.events) ? got.feed.events : []
  const last = [...events].reverse().find(e => e?.kind === 'tool')
  return last ? { text: oneLine(actionLabel(last)), at: msOf(last.t) } : null
}
const whole = v => (Number.isSafeInteger(v) && v > 0 ? v : 0)
```

(d) Change the signature of `lensFor` to take the three new deps:

```js
export function lensFor(project, { root = DATA_ROOT, live = [], projects = [], entries = {}, readTail = tailAfter, scan = async () => null, validate = validateFlow, where = () => null, ended = async () => null, readRaw = readLine } = {}) {
```

and replace the line `const mine = (Array.isArray(live) ? live : []).filter(s => ownerOf(s?.cwd, projects) === project.id)` with:

```js
  const everyone = Array.isArray(live) ? live : []
  const mine = everyone.filter(s => ownerOf(s?.cwd, projects) === project.id)
```

(e) Replace the whole `latest()` function with:

```js
  async function latest() {
    const top = moved()[0]
    if (!top) return null
    try {
      const last = latestOf(await scan(top.file, top.s.cwd))
      return last && { agent: top.s.name || 'Unnamed session', ...last }
    } catch {
      return null
    }
  }

  /** Each live session of this project, for the project page. One scan each, so only a page that is open asks. */
  async function agents() {
    const waiting = new Set(waits().map(w => w.sessionId))
    const files = new Map(moved().map(m => [m.s.sessionId, m.file])) // only a session file that is really there
    const out = []
    for (const s of mine) {
      let last = null
      const file = files.get(s.sessionId)
      if (file) {
        try {
          last = latestOf(await scan(file, s.cwd))
        } catch {
          last = null // a file that cannot be read is no latest step
        }
      }
      out.push({ sessionId: String(s.sessionId ?? ''), name: s.name || 'Unnamed session', status: s.status === 'busy' ? 'busy' : 'idle', startedAt: msOf(s.startedAt), waiting: waiting.has(s.sessionId), latest: last })
    }
    return out
  }

  /**
   * The session file of one of THIS project's sessions: a live one, else one that has ended (`ended`, the lookup
   * the Agents page uses). ⚠️ An id that is a live session of ANOTHER project finds nothing, even where the ended
   * lookup would match a folder: the looser folder match must never show one project's agent under another.
   */
  async function fileOf(sessionId) {
    if (typeof sessionId !== 'string' || !SAFE_ID.test(sessionId)) return null
    const s = mine.find(x => x.sessionId === sessionId)
    if (s) {
      const file = transcriptPath(s)
      return file ? { file, cwd: s.cwd, name: s.name || 'Unnamed session', ended: false } : null
    }
    if (everyone.some(x => x?.sessionId === sessionId)) return null
    let file = null
    try {
      file = await ended(sessionId)
    } catch {
      file = null
    }
    // an ended session is scanned with the project's repo as its own folder, as the Agents page does (server.mjs sessionFor)
    return typeof file === 'string' && file ? { file, cwd: typeof project.repo === 'string' ? project.repo : '', name: 'Ended session', ended: true } : null
  }

  async function steps(sessionId, { since = 0, before = 0, make = stepOf } = {}) {
    const f = await fileOf(sessionId)
    if (!f) return null
    const session = { sessionId, name: f.name, ended: f.ended }
    let got = null
    try {
      got = await scan(f.file, f.cwd)
    } catch {
      got = null
    }
    // no scan: the file cannot be read, or no worktree name is known this round (lens-routes.mjs scanWith)
    if (!Array.isArray(got?.feed?.events)) return { session, unread: true, steps: [], earliest: null, more: false, first: null, cursor: 0, cutOff: false }
    const page = pageOf(got.feed.events, { since: whole(since), before: whole(before) }, make)
    // the feed starts late when the file is longer than its tail window, or when it has dropped its oldest steps
    const cutOff = whole(got.feedFrom) > 0 || (page.first !== null && page.first > 1)
    return { session, unread: false, ...page, cursor: whole(got.feed.seq), cutOff }
  }

  /** The raw line behind a step: null when the session is not this project's, { gone: true } when it cannot be read. */
  async function rawLine(sessionId, seq) {
    if (!whole(seq)) return null
    const f = await fileOf(sessionId)
    if (!f) return null
    let at = null
    try {
      const got = await scan(f.file, f.cwd)
      at = got ? where(got, seq) : null
    } catch {
      at = null
    }
    const call = at ? readRaw(f.file, at.call) : null
    if (!call) return { gone: true }
    return { gone: false, call, result: at.result ? readRaw(f.file, at.result) : null }
  }
```

(f) Change the `return` at the end of `lensFor` to:

```js
  return { project, dataDir, flows, flow, sessions, waits, spend, lastMove, latest, agents, steps, rawLine, problems: () => [...said], missing: () => !isDir(dataDir) }
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `node --test test/lens-raw.test.mjs test/project-lens.test.mjs test/lens-routes.test.mjs test/all-projects-ui.test.mjs test/phone-projects.test.mjs`
Expected: PASS, 0 fail. (The last three do not build a latest line themselves; if one pins `Bash npm test` as a lens OUTPUT, change that expectation to `Ran: npm test` and say so in the report. A fixture that only passes such a string through stays.)

- [ ] **Step 6: Add the file to the check list**

Run the helper with `NAME=lens-raw.mjs`, then `node --test test/check-list.test.mjs && node tools/check.mjs`.
Expected: PASS, and `375 files checked.`

- [ ] **Step 7: Leave the work unstaged for the controller**

The controller commits `lens-raw.mjs project-lens.mjs test/lens-raw.test.mjs test/project-lens.test.mjs package.json` with the subject
`Let the lens read the steps of one agent and the raw line behind a step`.

---

### Task 4: Serve one project: its flows, its agents, an agent's steps, a raw line

**Files:**
- Create: `lens-zoom-routes.mjs`
- Modify: `server.mjs` (import, build, answer)
- Test: `test/lens-zoom-routes.test.mjs` (new)
- Modify: `package.json` (`checkList`, `lens-zoom-routes.mjs`)

**Interfaces:**
- Consumes: `lensFor` and its readers `flows()`, `flow(id)`, `sessions()`, `agents()`, `steps()`, `rawLine()`, `missing()` (Task 3); `flowsList`, `flowDetail` (Task 2); `PROJECT_ID` (`project-store.mjs`); `hostAllowed` (`local-origin.mjs`); `lineOf` (Task 1); `scanWith` (`lens-routes.mjs`); `sessionFile` (`subagents.mjs`); `lensWorld()` in `server.mjs`, which answers `{ projects: [{ id, name, repo, sessionCwdMatch, match, watched, … }], sessions, orchestrations }`.
- Produces: `makeLensZoomRoute({ world, scanner, where, ended, lens?, root?, port, waitEntries?, readTail?, now? }) -> { handle, flows, flow, agents, steps, raw }`.
  - `scanner() -> Promise<(file, cwd) => scan | null>`: called ONCE per read, so the worktree names are listed once.
  - `ended(project, sessionId) -> Promise<string | null>`: the file of an ended session of that project.
  - `handle(req, res, url) -> Promise<boolean>` for `GET|HEAD /api/lens/<projectId>/{flows,flow,agents,steps,raw}`.
  - The same reads as functions, for the phone (Task 7): `flows(projectId)`, `flow(projectId, id)`, `agents(projectId)`, `steps(projectId, sessionId, { since?, before?, make? })`, `raw(projectId, sessionId, seq)`. Each answers `null` for a project that is not in the list.
- Answers (every one carries `project: { id, name, watched, missing }`):
  - `flows` 200 `{ project, open, done, left, invalid }`
  - `flow?id=` 200 `{ project, flow }`; 404 `{ error: 'Not found in this project.', what: 'item', project }`
  - `agents` 200 `{ project, agents }`
  - `steps?session=&since=&before=` 200 `{ project, found: true, session, unread, steps, earliest, more, first, cursor, cutOff }`; 404 as `flow`
  - `raw?session=&seq=` 200 `{ project, call, result }`; 410 `{ error: 'This step can no longer be read.', what: 'step', project }`; 404 as `flow`; 403 `{ error: 'Raw lines are read on this PC only.' }` for a Host that is not this machine
  - any of them: 404 `{ error: 'This project is no longer in the list.', what: 'project' }`; 405 with `allow: GET, HEAD`; 500 `{ error: 'This project could not be read.' }`

- [ ] **Step 1: Write the failing test**

Create `test/lens-zoom-routes.test.mjs`:

```js
// Tests for lens-zoom-routes.mjs: one project read only, level by level (spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, sections 4 and 5). The lens is a fake here (it has its
// own tests), so a route is a pure function of the world and of what the lens answers.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lens-zoom-test-'))
process.env.FACTORY_DATA_DIR = ROOT
const Z = await import('../lens-zoom-routes.mjs')
after(() => fs.rmSync(ROOT, { recursive: true, force: true }))

const HERE = path.dirname(fileURLToPath(import.meta.url))
const NOW = new Date(2026, 11, 23, 12).getTime()
const PROJECTS = [
  { id: 'main', name: 'Main', primary: true, repo: 'C:/Work/Main', sessionCwdMatch: 'main', match: 'main', watched: true },
  { id: 'side', name: 'Side <2>', repo: 'C:/Work/Side', sessionCwdMatch: 'side', match: 'side', watched: false },
]
const SESSIONS = [{ sessionId: 'a', cwd: 'C:/Work/Main', name: 'Agent a' }]
const FLOW = { id: 'f1', title: 'Flow one', agent: 'Agent a', status: 'open', createdAt: new Date(NOW - 5000).toISOString(), updatedAt: new Date(NOW - 1000).toISOString(), nodes: [] }

function fakeLens(seen = []) {
  return (project, deps) => {
    seen.push({ id: project.id, deps })
    if (project.id === 'side' && deps.entries?.explode) throw new Error('unreadable')
    return {
      project,
      missing: () => project.id === 'side',
      flows: () => ({ flows: [FLOW], invalid: ['torn'] }),
      flow: id => (id === 'f1' ? FLOW : null),
      sessions: () => SESSIONS,
      agents: async () => [{ sessionId: 'a', name: 'Agent a', status: 'busy', startedAt: 0, waiting: false, latest: null }],
      steps: async (sessionId, opts) => (sessionId === 'a' ? { session: { sessionId, name: 'Agent a', ended: false }, unread: false, steps: [{ seq: 1, kind: 'said', text: 'hi' }], earliest: 1, more: false, first: 1, cursor: 1, cutOff: false, opts } : null),
      rawLine: async (sessionId, seq) => (sessionId !== 'a' ? null : seq === 2 ? { gone: false, call: { text: '{"a":1}', cut: false, size: 7 }, result: null } : { gone: true }),
    }
  }
}
const world = () => ({ projects: PROJECTS, sessions: SESSIONS, orchestrations: [] })
const make = (extra = {}) => Z.makeLensZoomRoute({ world, lens: fakeLens(), port: 4317, waitEntries: () => ({}), now: () => NOW, ...extra })

async function call(route, target, { method = 'GET', host = 'localhost:4317' } = {}) {
  const out = { code: 0, head: {}, body: undefined }
  const res = { writeHead: (code, head) => { out.code = code; out.head = head }, end: body => { out.body = body } }
  const handled = await route.handle({ method, headers: { host } }, res, new URL(target, 'http://localhost'))
  return handled ? { ...out, json: out.body ? JSON.parse(out.body) : null } : null
}

test('only /api/lens/ is ours; an address under it that is no route is 404', async () => {
  const route = make()
  assert.equal(await call(route, '/api/all-projects'), null)
  assert.equal(await call(route, '/api/lensx/main/flows'), null)
  for (const p of ['/api/lens/main', '/api/lens/main/', '/api/lens/main/secrets', '/api/lens/main/flows/x', '/api/lens//flows']) {
    assert.equal((await call(route, p)).code, 404, p)
  }
})

test('READ ONLY: GET and HEAD are answered, anything else is 405', async () => {
  const route = make()
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const no = await call(route, '/api/lens/main/flows', { method })
    assert.equal(no.code, 405, method)
    assert.equal(no.head.allow, 'GET, HEAD')
  }
  const head = await call(route, '/api/lens/main/flows', { method: 'HEAD' })
  assert.equal(head.code, 200)
  assert.equal(head.body, undefined)
  assert.equal((await call(route, '/api/lens/main/flows')).head['cache-control'], 'no-store')
})

test('a project is named by its id and must be in the list', async () => {
  const seen = []
  const route = make({ lens: fakeLens(seen) })
  for (const p of ['/api/lens/nobody/flows', '/api/lens/Main/flows', '/api/lens/..%2Fmain/flows', '/api/lens/%E0%A4%A/flows', '/api/lens/main%00/agents']) {
    const got = await call(route, p)
    assert.equal(got.code, 404, p)
    assert.deepEqual(got.json, { error: 'This project is no longer in the list.', what: 'project' }, p)
  }
  assert.deepEqual(seen, []) // no lens was ever built for an id that is not a project
})

test('flows: the project and its list, with how many files were left out', async () => {
  const got = await call(make(), '/api/lens/side/flows')
  assert.equal(got.code, 200)
  assert.deepEqual(got.json.project, { id: 'side', name: 'Side <2>', watched: false, missing: true })
  assert.deepEqual(got.json.open.map(f => f.id), ['f1'])
  assert.deepEqual([got.json.done, got.json.left, got.json.invalid], [[], 0, 1])
})

test('flow: one flow by id; an id the project does not have is Not found in this project', async () => {
  const route = make()
  const got = await call(route, '/api/lens/main/flow?id=f1')
  assert.equal(got.code, 200)
  assert.equal(got.json.flow.title, 'Flow one')
  assert.equal(got.json.flow.agentSession, 'a') // the live session named as the flow agent
  for (const p of ['/api/lens/main/flow?id=nope', '/api/lens/main/flow', '/api/lens/main/flow?id=../f1']) {
    const no = await call(route, p)
    assert.equal(no.code, 404, p)
    assert.deepEqual(no.json, { error: 'Not found in this project.', what: 'item', project: { id: 'main', name: 'Main', watched: true, missing: false } }, p)
  }
})

test('agents: the live sessions of the project', async () => {
  const got = await call(make(), '/api/lens/main/agents')
  assert.equal(got.code, 200)
  assert.deepEqual(got.json.agents.map(a => [a.sessionId, a.status]), [['a', 'busy']])
})

test('steps: one page of a session; since and before are whole numbers or nothing', async () => {
  const route = make()
  const got = await call(route, '/api/lens/main/steps?session=a&since=12&before=40')
  assert.equal(got.code, 200)
  assert.deepEqual([got.json.found, got.json.cursor, got.json.steps.length], [true, 1, 1])
  assert.deepEqual(got.json.opts, { since: 12, before: 40 })
  assert.deepEqual((await call(route, '/api/lens/main/steps?session=a&since=x&before=-3')).json.opts, { since: 0, before: 0 })
  assert.deepEqual((await call(route, '/api/lens/main/steps?session=a&since=1.5')).json.opts, { since: 0, before: 0 })
  for (const p of ['/api/lens/main/steps?session=zzz', '/api/lens/main/steps']) {
    const no = await call(route, p)
    assert.equal(no.code, 404, p)
    assert.equal(no.json.what, 'item', p)
  }
})

test('raw: the line behind a step; gone is 410; another session is 404', async () => {
  const route = make()
  const got = await call(route, '/api/lens/main/raw?session=a&seq=2')
  assert.equal(got.code, 200)
  assert.deepEqual(got.json, { project: { id: 'main', name: 'Main', watched: true, missing: false }, call: { text: '{"a":1}', cut: false, size: 7 }, result: null })
  const gone = await call(route, '/api/lens/main/raw?session=a&seq=9')
  assert.equal(gone.code, 410)
  assert.deepEqual([gone.json.error, gone.json.what], ['This step can no longer be read.', 'step'])
  assert.equal((await call(route, '/api/lens/main/raw?session=other&seq=2')).code, 404)
})

test('RAW LINES NEVER LEAVE THIS MACHINE: a Host that is not this PC is refused before any lens is built', async () => {
  const seen = []
  const route = make({ lens: fakeLens(seen) })
  for (const host of ['100.68.108.24:4318', 'evil.example:4317', 'localhost:9999', '', undefined]) {
    const no = await call(route, '/api/lens/main/raw?session=a&seq=2', { host })
    assert.equal(no.code, 403, String(host))
    assert.deepEqual(no.json, { error: 'Raw lines are read on this PC only.' })
  }
  assert.deepEqual(seen, [])
  assert.equal((await call(route, '/api/lens/main/raw?session=a&seq=2', { host: '127.0.0.1:4317' })).code, 200)
})

test('the lens of a read is handed the world, ONE scan function for the whole read, where, and an ended lookup bound to its project', async () => {
  const seen = []
  let scanners = 0
  const scan = async () => null
  const where = () => null
  const endedFor = []
  const route = make({ lens: fakeLens(seen), scanner: async () => (scanners++, scan), where, ended: async (p, id) => (endedFor.push([p.id, id]), null) })
  await call(route, '/api/lens/side/agents')
  assert.equal(scanners, 1)
  const { deps } = seen[0]
  assert.equal(deps.scan, scan)
  assert.equal(deps.where, where)
  assert.deepEqual([deps.live, deps.projects], [SESSIONS, PROJECTS])
  await deps.ended('gone-session')
  assert.deepEqual(endedFor, [['side', 'gone-session']])
})

test('a project that cannot be read is a 500 in plain words, never a throw', async () => {
  const route = make({ waitEntries: () => ({ explode: true }) })
  const got = await call(route, '/api/lens/side/flows')
  assert.equal(got.code, 500)
  assert.deepEqual(got.json, { error: 'This project could not be read.' })
  assert.equal((await call(route, '/api/lens/main/flows')).code, 200) // the other project carries on
})

test('the same reads as functions, for the phone: a project that is not in the list is null, and steps take a maker', async () => {
  const route = make()
  assert.equal(await route.flows('nobody'), null)
  assert.equal(await route.agents(7), null)
  const make1 = e => e
  assert.equal((await route.steps('main', 'a', { since: '5', make: make1 })).opts.make, make1)
  assert.deepEqual((await route.steps('main', 'a', { since: '5' })).opts, { since: 5, before: 0 })
  assert.equal((await route.steps('main', 'zzz')).found, false)
  assert.equal((await route.flow('main', 'nope')).flow, null)
})

test('the server builds the route with the real worktree names and answers it before the factory routes', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'server.mjs'), 'utf8')
  assert.match(src, /import \{ makeLensZoomRoute \} from '\.\/lens-zoom-routes\.mjs'/)
  const built = src.slice(src.indexOf('const lensZoomRoute = makeLensZoomRoute('), src.indexOf('/** Predict and warn'))
  assert.match(built, /world: lensWorld/)
  assert.match(built, /where: lineOf/)
  assert.match(built, /scanner: async \(\) => scanWith\(new Set\(\(await listWorktrees\(\)\)\.map\(w => path\.basename\(w\.path\)\)\), scanTranscript\)/)
  assert.doesNotMatch(built, /new Set\(\)/) // never an empty set handed to the shared scan
  assert.match(built, /ended: \(p, sessionId\) => \(p\.match \? sessionFile\(\{ claudeDirs: CLAUDE_DIRS, match: p\.match, sessionId \}\) : null\)/)
  const answer = src.indexOf('if (await lensZoomRoute.handle(req, res, url)) return')
  assert.ok(answer > src.indexOf('if (await allProjectsRoute.handle(req, res, url)) return'))
  assert.ok(answer < src.indexOf('if (FACTORY_PREFIXES.some('))
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/lens-zoom-routes.test.mjs`
Expected: FAIL with `Cannot find module`.

- [ ] **Step 3: Write `lens-zoom-routes.mjs`**

```js
// One project, read only, level by level: the server half of the zoom path (public/project-zoom.js). Spec:
// docs/superpowers/specs/2026-12-23-all-projects-design.md, sections 4 and 5.
//
//   GET /api/lens/<projectId>/flows                       the flows list of the project page (lens-flows.mjs flowsList)
//   GET /api/lens/<projectId>/flow?id=                    one flow (flowDetail)
//   GET /api/lens/<projectId>/agents                      its live sessions, each with its latest action
//   GET /api/lens/<projectId>/steps?session=&since=&before=   one page of a session's steps (lens-steps.mjs)
//   GET /api/lens/<projectId>/raw?session=&seq=           the raw line behind a step, and of its result
//   (HEAD too; anything else is 405. Every answer carries `project: { id, name, watched, missing }`.)
//
//   makeLensZoomRoute({ world, scanner, where, ended, port, ... }) -> { handle, flows, flow, agents, steps, raw }
//     The five reads are also plain functions, for the phone's own two actions (phone-actions.mjs), which hand
//     `steps` the phone's step maker. Each answers null for a project that is not in the list.
//
// NOTHING IS KEPT: every read builds a lens for its project (project-lens.mjs) from the world as it is now, so a
// project added or removed a second ago is right. The lens cannot write, so no request can change a project.
// IDS BEFORE PATHS: the project id is held to PROJECT_ID and must be in the list BEFORE a lens is built; the lens
// holds the flow id and the session id to their own rules.
// ⚠️ RAW LINES NEVER LEAVE THIS MACHINE: `raw` answers only a Host of this PC (local-origin.mjs hostAllowed), checked
// HERE as well as at the server's door, and it is not among the reads the phone is given (phone-wiring.mjs).
// ⚠️ ONE SCAN FUNCTION PER READ (`scanner`): server.mjs lists the worktree names once and hands back the round's
// scan (lens-routes.mjs scanWith), so the shared transcript scan is never called with an empty set.

import { flowDetail, flowsList } from './lens-flows.mjs'
import { lensFor } from './project-lens.mjs'
import { hostAllowed } from './local-origin.mjs'
import { PROJECT_ID } from './project-store.mjs'
import { readWaits, tailAfter } from './waiting.mjs'

const ROUTE = /^\/api\/lens\/([^/]+)\/(flows|flow|agents|steps|raw)$/
export const GONE_PROJECT = 'This project is no longer in the list.'
export const NOT_FOUND = 'Not found in this project.'
export const GONE_STEP = 'This step can no longer be read.'
const LOCAL_ONLY = 'Raw lines are read on this PC only.'

const list = v => (Array.isArray(v) ? v : [])
/** A whole number above 0 from a query value, else 0. */
const int = v => {
  const n = typeof v === 'string' && /^\d{1,15}$/.test(v) ? Number(v) : typeof v === 'number' ? v : 0
  return Number.isSafeInteger(n) && n > 0 ? n : 0
}

export function makeLensZoomRoute({ world, scanner = async () => async () => null, where = () => null, ended = async () => null, lens = lensFor, root, port, waitEntries = readWaits, readTail = tailAfter, now = () => Date.now() }) {
  /** The lens of one added project, built for ONE read; null when the id is not a project of the list. */
  async function open(projectId) {
    if (typeof projectId !== 'string' || !PROJECT_ID.test(projectId)) return null
    const w = world() || {}
    const projects = list(w.projects)
    const p = projects.find(x => x?.id === projectId)
    if (!p) return null
    const scan = await scanner()
    const l = lens(p, { root, live: list(w.sessions), projects, entries: waitEntries() || {}, readTail, scan, where, ended: sessionId => ended(p, sessionId) })
    return { l, about: { id: p.id, name: p.name, watched: !!p.watched, missing: l.missing() } }
  }

  async function flows(projectId) {
    const o = await open(projectId)
    if (!o) return null
    const read = o.l.flows()
    return { project: o.about, ...flowsList(read.flows, now()), invalid: read.invalid.length }
  }
  async function flow(projectId, id) {
    const o = await open(projectId)
    if (!o) return null
    const f = o.l.flow(id)
    return { project: o.about, flow: f ? flowDetail(f, o.l.sessions()) : null }
  }
  async function agents(projectId) {
    const o = await open(projectId)
    return o && { project: o.about, agents: await o.l.agents() }
  }
  async function steps(projectId, sessionId, { since, before, make } = {}) {
    const o = await open(projectId)
    if (!o) return null
    const got = await o.l.steps(sessionId, { since: int(since), before: int(before), ...(make ? { make } : {}) })
    return { project: o.about, found: !!got, ...(got || {}) }
  }
  async function raw(projectId, sessionId, seq) {
    const o = await open(projectId)
    return o && { project: o.about, raw: await o.l.rawLine(sessionId, int(seq)) }
  }

  async function handle(req, res, url) {
    if (!url.pathname.startsWith('/api/lens/')) return false
    const head = { 'content-type': 'application/json', 'cache-control': 'no-store' }
    const send = (code, body, extra = {}) => {
      res.writeHead(code, { ...head, ...extra })
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(body))
      return true
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, { error: 'GET and HEAD only.' }, { allow: 'GET, HEAD' })
    const m = ROUTE.exec(url.pathname)
    if (!m) return send(404, { error: 'Not found.' })
    const what = m[2]
    // ⚠️ before anything is read: a raw line can hold a secret, and only this PC may ask for one
    if (what === 'raw' && !hostAllowed(req.headers.host, port)) return send(403, { error: LOCAL_ONLY })
    let id = ''
    try {
      id = decodeURIComponent(m[1])
    } catch {
      id = '' // a malformed escape is no project id
    }
    const q = url.searchParams
    try {
      const got = what === 'flows' ? await flows(id)
        : what === 'flow' ? await flow(id, q.get('id'))
        : what === 'agents' ? await agents(id)
        : what === 'steps' ? await steps(id, q.get('session'), { since: q.get('since'), before: q.get('before') })
        : await raw(id, q.get('session'), q.get('seq'))
      if (!got) return send(404, { error: GONE_PROJECT, what: 'project' })
      const missing = () => send(404, { error: NOT_FOUND, what: 'item', project: got.project })
      if (what === 'flow' && !got.flow) return missing()
      if (what === 'steps' && !got.found) return missing()
      if (what === 'raw') {
        if (!got.raw) return missing()
        if (got.raw.gone) return send(410, { error: GONE_STEP, what: 'step', project: got.project })
        return send(200, { project: got.project, call: got.raw.call, result: got.raw.result })
      }
      return send(200, got)
    } catch {
      return send(500, { error: 'This project could not be read.' })
    }
  }

  return { handle, flows, flow, agents, steps, raw }
}
```

- [ ] **Step 4: Wire it into `server.mjs`**

(a) Add the import below the `lens-routes.mjs` import:

```js
import { makeLensZoomRoute } from './lens-zoom-routes.mjs'
```

(b) In the import list from `./transcripts.mjs`, add `lineOf,` on its own line after `idsInText,` (the list is one name a line).

(c) Directly ABOVE the comment line that starts `/** Predict and warn (predict-routes.mjs)`, add:

```js
/**
 * One project, read only (lens-zoom-routes.mjs): its flows, its agents, an agent's steps and the raw line behind a
 * step, for the zoom pages of All projects. Each read builds a lens from lensWorld() as it is now.
 * ⚠️ scanner: the REAL worktree names, listed once per read, for the reason the round above gives: scanTranscript
 * keeps ONE cached scan per file, shared with the Agents page and solo walkthroughs. With no name listed, scanWith
 * answers null and the page says the steps cannot be read right now.
 * ended: a session that has closed is found the way the Agents page finds one (subagents.mjs sessionFile), by the
 * project's own folder match; a project with no match finds none.
 */
const lensZoomRoute = makeLensZoomRoute({
  world: lensWorld,
  port: PORT,
  where: lineOf,
  scanner: async () => scanWith(new Set((await listWorktrees()).map(w => path.basename(w.path))), scanTranscript),
  ended: (p, sessionId) => (p.match ? sessionFile({ claudeDirs: CLAUDE_DIRS, match: p.match, sessionId }) : null),
})
```

(d) In the request handler, directly below `    if (await allProjectsRoute.handle(req, res, url)) return`, add:

```js
    if (await lensZoomRoute.handle(req, res, url)) return
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `node --test test/lens-zoom-routes.test.mjs test/lens-routes.test.mjs`
Expected: PASS, 0 fail.

- [ ] **Step 6: Add the file to the check list**

Run the helper with `NAME=lens-zoom-routes.mjs`, then `node --test test/check-list.test.mjs && node tools/check.mjs`.
Expected: PASS, and `376 files checked.`

- [ ] **Step 7: Leave the work unstaged for the controller**

The controller commits `lens-zoom-routes.mjs server.mjs test/lens-zoom-routes.test.mjs package.json` with the subject
`Serve one project read only: its flows, its agents, the steps of an agent and the raw line behind a step`.

---

### Task 5: Draw the zoom pages as pure markup

**Files:**
- Create: `public/project-zoom.js` (the pure half only: it sets `window.ProjectZoom` and has NO live code)
- Test: `test/project-zoom-ui.test.mjs` (new)
- Modify: `package.json` (`checkList`, `public/project-zoom.js`)

**Interfaces:**
- Consumes: the answers of Task 4, exactly as listed there. `window.Shell.ago(iso, now)` (`public/shell.js`) for an age; `window.AllProjects.WORDS`, `.money(usd)`, `.clock(iso)` (`public/all-projects.js`). A card of `GET /api/all-projects`: `{ id, name, watched, state, waiting, done: { today, week, prs, open }, cost: { today, week, counting } }`.
- Produces `window.ProjectZoom`:
  - `hrefOf({ id, kind?, sub? }) -> string` (`#/projects/<id>`, `#/projects/<id>/flow/<flowId>`, `#/projects/<id>/agent/<sessionId>`)
  - `crumbs(project, last?)`, `bannerHtml(project)`
  - `projectHtml({ project, card, agents, flows, failed }, now)` (level 2)
  - `flowHtml({ project, flow }, now)` (level 3a)
  - `stepsFrame({ project, session, unread, more, cutOff })` (level 3b, with an empty `<ol data-pz-steps>`), `topHtml({ more, cutOff })`, `stepHtml(step, canRaw)`, `lineHtml(step, canRaw)`
  - `rawHtml(raw)` (level 4) where `raw` is `{ call, result }` or `{ error }`; `pretty(text)`
  - `mergeSteps(have, incoming)`, `goneHtml(what, project)` (`what` is `'project'` or `'item'`), `waitHtml()`
- Hooks the live half (Task 6) relies on: `data-pz-switch="<projectId>"`, `data-pz-steps`, `data-pz-step="<seq>"`, `data-pz-raw="<seq>"` (a button, `aria-expanded`), `data-pz-rawbox`, `data-pz-top`, `data-pz-earlier`, and the class `pz-line`.

- [ ] **Step 1: Write the failing test**

Create `test/project-zoom-ui.test.mjs`:

```js
// Tests for public/project-zoom.js: the zoom pages of All projects as pure markup (spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 4). Browser scripts in a vm with a bare window.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
const read = f => fs.readFileSync(path.join(PUBLIC, f), 'utf8')
const w = {}
const ctx = { window: w }
for (const f of ['shell.js', 'all-projects.js', 'project-zoom.js']) vm.runInNewContext(read(f), ctx)
const Z = w.ProjectZoom

const NOW = new Date(2026, 11, 23, 14, 5).getTime()
const iso = ms => new Date(ms).toISOString()
const SIDE = { id: 'side', name: 'Side <2>', watched: false, missing: false }
const MAIN = { id: 'main', name: 'Main', watched: true, missing: false }
const CARD = { id: 'side', name: 'Side <2>', watched: false, state: 'waiting', waiting: 2, done: { today: 1, week: 4, prs: 1, open: 3 }, cost: { today: 1.5, week: 9, counting: false } }
const AGENTS = [
  { sessionId: 'sess-1', name: 'Agent <1>', status: 'busy', startedAt: 0, waiting: true, latest: { text: 'Ran: npm <test>', at: NOW - 200_000 } },
  { sessionId: 'sess-2', name: 'Agent 2', status: 'idle', startedAt: 0, waiting: false, latest: null },
]
const ROW = { id: 'f-1', title: 'Flow <one>', status: 'blocked', agent: 'Agent <1>', solo: true, asks: 2, steps: { done: 1, total: 3 }, pr: null }
const FLOWS = { open: [ROW], done: [{ ...ROW, id: 'f-2', title: 'Flow two', status: 'done', solo: false, asks: 0 }], left: 2, invalid: 1 }
const said = (seq, text) => ({ seq, upd: seq, t: iso(NOW), kind: 'said', text })

test('an address per level, with every id encoded', () => {
  assert.equal(Z.hrefOf({ id: 'side' }), '#/projects/side')
  assert.equal(Z.hrefOf({ id: 'side', kind: 'flow', sub: 'f-1' }), '#/projects/side/flow/f-1')
  assert.equal(Z.hrefOf({ id: 'side', kind: 'agent', sub: 'a b/c' }), '#/projects/side/agent/a%20b%2Fc')
  assert.equal(Z.hrefOf({ id: 'side', kind: 'other', sub: 'x' }), '#/projects/side')
})

test('the breadcrumb: All projects, the project, then where you are; the last one is not a link', () => {
  const two = Z.crumbs(SIDE)
  assert.match(two, /<a class="link" href="#\/projects">All projects<\/a>/)
  assert.match(two, /<span aria-current="page">Side &lt;2&gt;<\/span>/)
  const three = Z.crumbs(SIDE, 'Agent <1>')
  assert.match(three, /<a class="link" href="#\/projects\/side">Side &lt;2&gt;<\/a>/)
  assert.match(three, /<span aria-current="page">Agent &lt;1&gt;<\/span>/)
  assert.equal((three.match(/aria-current/g) || []).length, 1)
})

test('the read-only line: Switch for a project that is not watched, Open the full page for the watched one', () => {
  const side = Z.bannerHtml(SIDE)
  assert.match(side, /Read-only: you are looking, not acting/)
  assert.match(side, /<button type="button" class="ap-btn" data-pz-switch="side">Switch to this project<\/button>/)
  assert.doesNotMatch(side, /Open the full page/)
  const main = Z.bannerHtml(MAIN)
  assert.match(main, /<a class="link" href="#\/agents" data-pz-full>Open the full page<\/a>/)
  assert.doesNotMatch(main, /data-pz-switch/)
})

test('one project: its state and figures, its agents with their latest step, its flows open first', () => {
  const h = Z.projectHtml({ project: SIDE, card: CARD, agents: AGENTS, flows: FLOWS }, NOW)
  assert.match(h, /Waiting on you: 2/)
  assert.match(h, /1 today · 4 in 7 days · 1 pull request · 3 open/)
  assert.match(h, /\$1\.50 today · \$9\.00 in 7 days/)
  assert.match(h, /<a class="link pz-row-name" href="#\/projects\/side\/agent\/sess-1">Agent &lt;1&gt;<\/a><span class="pz-chip pz-busy">working<\/span><span class="pz-chip pz-waiting">waiting on you<\/span>/)
  assert.match(h, /Ran: npm &lt;test&gt; <span class="ap-age">3m<\/span>/)
  assert.match(h, /href="#\/projects\/side\/agent\/sess-2">Agent 2<\/a><span class="pz-chip pz-idle">idle<\/span><span class="pz-latest pz-muted">No step yet<\/span>/)
  assert.match(h, /<a class="link pz-row-name" href="#\/projects\/side\/flow\/f-1">Flow &lt;one&gt;<\/a><span class="pz-chip pz-st-blocked">blocked<\/span><span class="pz-chip">solo<\/span><span class="pz-meta">1 of 3 steps · 2 open questions · Agent &lt;1&gt;<\/span>/)
  assert.ok(h.indexOf('Flow &lt;one&gt;') < h.indexOf('Finished in the last 7 days'))
  assert.ok(h.indexOf('Finished in the last 7 days') < h.indexOf('Flow two'))
  assert.match(h, /2 more flows are not shown\./)
  assert.match(h, /1 flow file could not be read and is left out\./)
})

test('one project with nothing: no agent online, no open flow, counting, a missing folder, a failed read', () => {
  const h = Z.projectHtml({ project: { ...SIDE, missing: true }, card: { ...CARD, state: 'offline', cost: { counting: true } }, agents: [], flows: { open: [], done: [], left: 0, invalid: 0 }, failed: true }, NOW)
  assert.match(h, /No agent online\./)
  assert.match(h, /No open flow\./)
  assert.match(h, /<dd>counting<\/dd>/)
  assert.match(h, /The data folder of Side &lt;2&gt; is missing\./)
  assert.match(h, /<p class="pz-muted" role="status">The dashboard is not answering\. This is the last read\.<\/p>/)
  assert.doesNotMatch(h, /Finished in the last 7 days|not shown|left out/)
  assert.doesNotThrow(() => Z.projectHtml({ project: SIDE, card: null, agents: null, flows: null }, NOW))
})

test('one flow: its steps with their state, its questions with any answer, its story, summary and pull request', () => {
  const flow = {
    ...ROW, why: 'Because <it> matters', archived: true, createdAt: iso(NOW - 3 * 86_400_000), updatedAt: iso(NOW - 7_200_000),
    nodes: [
      { id: 'n1', type: 'step', title: 'Write <the> code', status: 'done' },
      { id: 'n2', type: 'check', title: 'Run the tests', status: 'doing' },
      { id: 'n3', type: 'ask', title: 'Ship it?', status: null, answer: null },
      { id: 'n4', type: 'ask', title: 'Which name?', status: null, answer: 'Zoom <it>' },
      { id: 'n5', type: 'note', title: 'Careful', status: null },
    ],
    story: [{ who: 'Agent <1>', did: 'Wrote the route', why: 'It was missing' }],
    summary: 'All <done>', pr: { url: 'https://github.com/x/y/pull/7', number: 7, state: 'open' }, hasPage: true, shots: 2, agentSession: 'sess-1',
  }
  const h = Z.flowHtml({ project: SIDE, flow }, NOW)
  assert.match(h, /<h2 class="pz-title">Flow &lt;one&gt;<\/h2><span class="pz-chip pz-st-blocked">blocked<\/span><span class="pz-chip">solo<\/span><span class="pz-chip">archived<\/span>/)
  assert.match(h, /Agent: <a class="link" href="#\/projects\/side\/agent\/sess-1">Agent &lt;1&gt;<\/a> · created 3d · updated 2h/)
  assert.match(h, /Because &lt;it&gt; matters/)
  assert.match(h, /<span class="pz-chip pz-ns-done">done<\/span><span class="pz-node-title">Write &lt;the&gt; code<\/span>/)
  assert.match(h, /<span class="pz-chip pz-ns-doing">doing<\/span><span class="pz-node-title">Run the tests<\/span>/)
  assert.match(h, /<span class="pz-chip">question<\/span><span class="pz-node-title">Ship it\?<\/span><span class="pz-chip pz-waiting">not answered yet<\/span>/)
  assert.match(h, /<span class="pz-node-title">Which name\?<\/span><span class="pz-answer">Answer: Zoom &lt;it&gt;<\/span>/)
  assert.match(h, /<span class="pz-chip">note<\/span><span class="pz-node-title">Careful<\/span>/)
  assert.match(h, /<b>Agent &lt;1&gt;<\/b> Wrote the route <span class="pz-muted">It was missing<\/span>/)
  assert.match(h, /All &lt;done&gt;/)
  assert.match(h, /<a class="link" href="https:\/\/github\.com\/x\/y\/pull\/7" target="_blank" rel="noopener noreferrer">Pull request #7<\/a> \(open\)/)
  assert.match(h, /This flow has a page\. 2 screenshots\. Open them from the project itself\./)
  assert.doesNotMatch(h, /<form|<input|<textarea/) // a question is shown, with no way to answer here
})

test('one flow: an agent with no live session is a name, not a link; a link that is not https is not drawn', () => {
  const h = Z.flowHtml({ project: SIDE, flow: { ...ROW, agentSession: null, nodes: [], story: [], summary: '', pr: { url: 'javascript:alert(1)' }, hasPage: false, shots: 0 } }, NOW)
  assert.match(h, /Agent: Agent &lt;1&gt;/)
  assert.doesNotMatch(h, /\/agent\//)
  assert.doesNotMatch(h, /javascript:|Pull request|has a page|screenshot/)
  assert.match(h, /No steps yet\./)
})

test('a step is one line: the words of the agent, a request, a message, or an action with a short result', () => {
  assert.match(Z.lineHtml(said(5, 'All <green>'), true), /<span class="pz-who">Agent<\/span><span class="pz-words">All &lt;green&gt;<\/span>/)
  assert.match(Z.lineHtml({ ...said(6, 'Fix it'), kind: 'asked' }, true), /<span class="pz-who">You<\/span>/)
  assert.match(Z.lineHtml({ ...said(7, 'Go'), kind: 'message', from: 'Master <m>' }, true), /<span class="pz-who">From Master &lt;m&gt;<\/span>/)
  const action = extra => Z.lineHtml({ seq: 8, upd: 8, t: iso(NOW), kind: 'action', label: 'Ran: npm <test>', result: null, failed: false, running: false, ...extra }, true)
  assert.match(action({ result: '12 <passing>' }), /<span class="pz-label">Ran: npm &lt;test&gt;<\/span><span class="pz-res">12 &lt;passing&gt;<\/span>/)
  assert.match(action({ running: true }), /<span class="pz-res pz-muted">running…<\/span>/)
  assert.match(action({ failed: true, result: 'boom' }), /<span class="pz-res pz-failed">failed: boom<\/span>/)
  assert.match(action({ failed: true, result: '' }), /<span class="pz-res pz-failed">failed<\/span>/)
  assert.match(action({}), /<time class="pz-time">14:05<\/time>/)
})

test('Show raw is a button on this PC only, and a step has its own box for the raw line', () => {
  const li = Z.stepHtml(said(5, 'hi'), true)
  assert.match(li, /^<li class="pz-step pz-said" data-pz-step="5"><div class="pz-line">/)
  assert.match(li, /<button type="button" class="pz-rawbtn" data-pz-raw="5" aria-expanded="false">Show raw<\/button>/)
  assert.match(li, /<div class="pz-rawbox" data-pz-rawbox hidden><\/div><\/li>$/)
  assert.doesNotMatch(Z.stepHtml(said(5, 'hi'), false), /data-pz-raw=/)
})

test('the steps page: its frame, Load earlier while steps are kept, then Earlier steps are not kept', () => {
  const frame = Z.stepsFrame({ project: SIDE, session: { sessionId: 'sess-1', name: 'Agent <1>', ended: true }, unread: false, more: true, cutOff: true })
  assert.match(frame, /<h2 class="pz-title">Agent &lt;1&gt;<\/h2><span class="pz-chip">session ended<\/span>/)
  assert.match(frame, /<ol class="pz-steps" data-pz-steps><\/ol>/)
  assert.match(frame, /<div class="pz-top" data-pz-top tabindex="-1"><button type="button" class="ap-btn" data-pz-earlier>Load earlier<\/button><\/div>/)
  assert.match(Z.topHtml({ more: false, cutOff: true }), /<p class="pz-muted">Earlier steps are not kept\.<\/p>/)
  assert.equal(Z.topHtml({ more: false, cutOff: false }), '<div class="pz-top" data-pz-top tabindex="-1"></div>')
  const unread = Z.stepsFrame({ project: SIDE, session: { sessionId: 's', name: 'A', ended: false }, unread: true, more: false, cutOff: false })
  assert.match(unread, /<p class="pz-muted" role="status">The steps cannot be read right now\.<\/p>/)
  assert.doesNotMatch(unread, /session ended/)
})

test('the raw line: indented JSON, escaped; the call first, then its result; a cut line says its full size', () => {
  const one = Z.rawHtml({ call: { text: '{"a":"<b>","n":[1,2]}', cut: false, size: 21 }, result: null })
  assert.match(one, /<h4 class="pz-rawh">The line<\/h4><pre class="pz-pre" tabindex="0">\{\n  &quot;a&quot;: &quot;&lt;b&gt;&quot;,/)
  assert.doesNotMatch(one, /<b>/)
  const two = Z.rawHtml({ call: { text: '{"c":1}', cut: false, size: 7 }, result: { text: '{"big":"xxxx', cut: true, size: 1_203_000 } })
  assert.ok(two.indexOf('The call') < two.indexOf('Its result'))
  assert.match(two, /\{&quot;big&quot;:&quot;xxxx<\/pre><p class="pz-muted">Cut at 256 KB: the full line is 1175 KB\.<\/p>/)
  assert.match(Z.rawHtml({ error: 'This step can no longer be read.' }), /<p class="pz-muted" role="status">This step can no longer be read\.<\/p>/)
  assert.match(Z.rawHtml(null), /This step can no longer be read\./)
  assert.equal(Z.pretty('not json'), 'not json')
})

test('steps are kept by their number: a changed step replaces its old self, a new one is added in order', () => {
  const have = [said(1, 'a'), said(3, 'c')]
  const got = Z.mergeSteps(have, [said(3, 'c2'), said(2, 'b'), null, { kind: 'said' }])
  assert.deepEqual(Array.from(got, s => [s.seq, s.text]), [[1, 'a'], [2, 'b'], [3, 'c2']]) // Array.from: a list made in the vm has another prototype
  assert.equal(Z.mergeSteps(null, null).length, 0)
  assert.equal(have.length, 2) // the list it was handed is not changed
})

test('what is not there: a project that left the list, a flow or session the project does not have', () => {
  const p = Z.goneHtml('project')
  assert.match(p, /This project is no longer in the list\./)
  assert.match(p, /<a class="link" href="#\/projects">All projects<\/a>/)
  const i = Z.goneHtml('item', SIDE)
  assert.match(i, /Not found in this project\./)
  assert.match(i, /<a class="link" href="#\/projects\/side">Back to Side &lt;2&gt;<\/a>/)
  assert.match(Z.waitHtml(), /role="status">Reading…<\/p>/)
})

test('ESCAPED WHERE DRAWN: text from a project never becomes markup, in text or inside an attribute', () => {
  const evil = '"><img src=x onerror=alert(1)>'
  const project = { id: evil, name: evil, watched: false, missing: true }
  const pages = [
    Z.projectHtml({ project, card: { ...CARD, id: evil }, agents: [{ sessionId: evil, name: evil, status: 'busy', waiting: true, latest: { text: evil, at: NOW } }], flows: { open: [{ ...ROW, id: evil, title: evil, agent: evil }], done: [], left: 0, invalid: 0 } }, NOW),
    Z.flowHtml({ project, flow: { ...ROW, id: evil, title: evil, agent: evil, agentSession: evil, why: evil, nodes: [{ id: evil, type: 'ask', title: evil, status: null, answer: evil }, { id: evil, type: 'step', title: evil, status: evil }], story: [{ who: evil, did: evil, why: evil }], summary: evil, pr: { url: `https://x/${evil}`, number: 1, state: evil }, hasPage: true, shots: 1 } }, NOW),
    Z.stepsFrame({ project, session: { sessionId: evil, name: evil, ended: true }, unread: true, more: true, cutOff: true }),
    Z.stepHtml({ seq: evil, upd: 1, t: evil, kind: evil, text: evil }, true),
    Z.stepHtml({ seq: 4, upd: 4, t: iso(NOW), kind: 'action', label: evil, result: evil, failed: true, running: false }, true),
    Z.stepHtml({ seq: 5, upd: 5, t: iso(NOW), kind: 'message', from: evil, text: evil }, true),
    Z.rawHtml({ call: { text: evil, cut: true, size: evil }, result: { text: `{"k":"${'<img>'}"}`, cut: false, size: 1 } }),
    Z.rawHtml({ error: evil }),
    Z.goneHtml('item', project),
    Z.crumbs(project, evil),
    Z.bannerHtml(project),
  ]
  for (const h of pages) {
    assert.doesNotMatch(h, /<img/, h.slice(0, 200))
    assert.doesNotMatch(h, /="[^"]*"><img/, h.slice(0, 200))
    assert.doesNotMatch(h, /onerror=alert\(1\)>/, h.slice(0, 200))
  }
})

test('the file is the pure half only: no document, no fetch, no timer', () => {
  const src = read('project-zoom.js')
  const code = src.split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
  assert.doesNotMatch(code, /window\.document|fetch\(|setInterval|setTimeout|addEventListener/)
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/project-zoom-ui.test.mjs`
Expected: FAIL: `project-zoom.js` does not exist (ENOENT).

- [ ] **Step 3: Write `public/project-zoom.js`**

```js
// The zoom pages of All projects, as PURE markup: one project, one of its flows, one of its agents and the raw
// line behind a step (lens-zoom-routes.mjs). Spec: docs/superpowers/specs/2026-12-23-all-projects-design.md,
// section 4. The live half is project-zoom-live.js; this file touches no document, no network and no timer.
//
//   #/projects/<id>                      one project: its state and figures, its agents, its flows
//   #/projects/<id>/flow/<flowId>        one flow: steps, questions with any answer, story, summary, pull request
//   #/projects/<id>/agent/<sessionId>    one agent's steps, newest at the bottom; Show raw on each step
//
// READ ONLY: nothing here answers, sends, archives or deletes. The ONE button that changes anything is Switch to
// this project (the existing switch); the watched project has Open the full page instead (its Agents page).
// LEFT OUT ON PURPOSE (spec section 4): a flow's Page and its screenshots are only named, never linked.
// ⚠️ EVERYTHING from a project (names, titles, words, results, raw lines) is escaped where it is drawn, in text and
// inside attributes, and a link is drawn only for an https address (test/project-zoom-ui.test.mjs).
// TIMES: an age comes from Shell.ago and a clock time from AllProjects.clock (the copy rule: no page has a time
// helper of its own). A step shows a clock time, so a line never changes just because time passed.
//
//   PURE: hrefOf, crumbs, bannerHtml, projectHtml, flowHtml, stepsFrame, topHtml, stepHtml, lineHtml, rawHtml,
//         pretty, mergeSteps, goneHtml, waitHtml
;(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const enc = s => encodeURIComponent(String(s ?? ''))
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0)
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  const list = v => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [])
  const age = (iso, now) => window.Shell.ago(iso, now)
  const RAW_KB = 256 // lens-raw.mjs RAW_MAX, in KB

  /** Pure: the address of a level. */
  function hrefOf({ id, kind, sub } = {}) {
    return `#/projects/${enc(id)}${kind === 'flow' || kind === 'agent' ? `/${kind}/${enc(sub)}` : ''}`
  }

  /** Pure: All projects › the project › where you are. The last one is the page itself, so it is not a link. */
  function crumbs(project, last) {
    const name = project?.name || 'Project'
    const items = ['<a class="link" href="#/projects">All projects</a>']
    if (last === undefined || last === null) items.push(`<span aria-current="page">${esc(name)}</span>`)
    else items.push(`<a class="link" href="${esc(hrefOf({ id: project?.id }))}">${esc(name)}</a>`, `<span aria-current="page">${esc(last)}</span>`)
    return `<nav class="pz-crumbs" aria-label="Breadcrumb">${items.join('<span class="pz-sep" aria-hidden="true">›</span>')}</nav>`
  }

  /** Pure: the line that says this is a look, with the one way to act. */
  function bannerHtml(project) {
    const act = project?.watched
      ? '<a class="link" href="#/agents" data-pz-full>Open the full page</a>'
      : `<button type="button" class="ap-btn" data-pz-switch="${esc(project?.id)}">Switch to this project</button>`
    return `<div class="pz-banner"><p class="pz-readonly">Read-only: you are looking, not acting</p>${act}</div>`
  }

  // ═══ level 2: one project ═══

  const STATUS = { open: 'open', done: 'done', blocked: 'blocked', dropped: 'dropped' }

  function figuresHtml(card) {
    if (!card) return ''
    const A = window.AllProjects
    const state = Object.hasOwn(A.WORDS, card.state) ? card.state : 'idle'
    const word = state === 'waiting' ? `${A.WORDS.waiting}: ${num(card.waiting)}` : A.WORDS[state]
    const d = card.done || {}
    const c = card.cost
    const cost = !c || c.counting ? 'counting' : `${A.money(c.today)} today · ${A.money(c.week)} in 7 days`
    return `<p class="ap-state ap-${state}"><span class="ap-dot" aria-hidden="true"></span>${esc(word)}</p>` +
      `<dl class="ap-figs pz-figs"><div><dt>Done</dt><dd>${num(d.today)} today · ${num(d.week)} in 7 days · ${plural(num(d.prs), 'pull request')} · ${num(d.open)} open</dd></div>` +
      `<div><dt>Cost (estimate)</dt><dd>${cost}</dd></div></dl>`
  }

  function agentRow(a, project, now) {
    // ⚠️ Shell.ago takes a date string; latest.at is milliseconds (as on the cards, all-projects.js).
    const when = a.latest && typeof a.latest.at === 'number' && Number.isFinite(a.latest.at) ? age(new Date(a.latest.at).toISOString(), now) : ''
    const latest = a.latest
      ? `<span class="pz-latest">${esc(a.latest.text)}${when ? ` <span class="ap-age">${esc(when)}</span>` : ''}</span>`
      : '<span class="pz-latest pz-muted">No step yet</span>'
    const busy = a.status === 'busy'
    return `<li class="pz-row"><a class="link pz-row-name" href="${esc(hrefOf({ id: project.id, kind: 'agent', sub: a.sessionId }))}">${esc(a.name)}</a>` +
      `<span class="pz-chip pz-${busy ? 'busy' : 'idle'}">${busy ? 'working' : 'idle'}</span>${a.waiting ? '<span class="pz-chip pz-waiting">waiting on you</span>' : ''}${latest}</li>`
  }

  function flowRowHtml(f, project) {
    const st = Object.hasOwn(STATUS, f.status) ? f.status : 'open'
    const bits = [`${num(f.steps?.done)} of ${num(f.steps?.total)} steps`, ...(num(f.asks) > 0 ? [plural(num(f.asks), 'open question')] : []), ...(f.agent ? [esc(f.agent)] : [])]
    return `<li class="pz-row"><a class="link pz-row-name" href="${esc(hrefOf({ id: project.id, kind: 'flow', sub: f.id }))}">${esc(f.title)}</a>` +
      `<span class="pz-chip pz-st-${st}">${STATUS[st]}</span>${f.solo ? '<span class="pz-chip">solo</span>' : ''}<span class="pz-meta">${bits.join(' · ')}</span></li>`
  }

  /** Pure: level 2. `failed` says the last read did not answer and this is the one before it. */
  function projectHtml({ project, card, agents, flows, failed } = {}, now) {
    const p = project || {}
    const rows = list(agents)
    const open = list(flows?.open)
    const done = list(flows?.done)
    const left = num(flows?.left)
    const invalid = num(flows?.invalid)
    return `<div class="pz-page">${crumbs(p)}${bannerHtml(p)}` +
      (failed ? '<p class="pz-muted" role="status">The dashboard is not answering. This is the last read.</p>' : '') +
      (p.missing ? `<p class="ap-problem">The data folder of ${esc(p.name)} is missing.</p>` : '') +
      figuresHtml(card) +
      `<h2 class="pz-h">Agents</h2>${rows.length ? `<ul class="pz-list">${rows.map(a => agentRow(a, p, now)).join('')}</ul>` : '<p class="pz-muted">No agent online.</p>'}` +
      '<h2 class="pz-h">Flows</h2>' +
      (open.length ? `<ul class="pz-list">${open.map(f => flowRowHtml(f, p)).join('')}</ul>` : '<p class="pz-muted">No open flow.</p>') +
      (done.length ? `<h3 class="pz-h2">Finished in the last 7 days</h3><ul class="pz-list">${done.map(f => flowRowHtml(f, p)).join('')}</ul>` : '') +
      (left > 0 ? `<p class="pz-muted">${plural(left, 'more flow')} ${left === 1 ? 'is' : 'are'} not shown.</p>` : '') +
      (invalid > 0 ? `<p class="ap-problem">${plural(invalid, 'flow file')} could not be read and ${invalid === 1 ? 'is' : 'are'} left out.</p>` : '') + '</div>'
  }

  // ═══ level 3a: one flow ═══

  const NODE_WORD = { todo: 'to do', doing: 'doing', done: 'done', blocked: 'blocked', skipped: 'skipped' }

  function nodeHtml(n) {
    const title = `<span class="pz-node-title">${esc(n.title)}</span>`
    if (n.type === 'ask') {
      // shown, with no way to answer here: answering is acting, and acting needs Switch to this project
      const answer = n.answer == null ? '<span class="pz-chip pz-waiting">not answered yet</span>' : `<span class="pz-answer">Answer: ${esc(n.answer)}</span>`
      return `<li class="pz-node pz-node-ask"><span class="pz-chip">question</span>${title}${answer}</li>`
    }
    if (n.type === 'note') return `<li class="pz-node pz-node-note"><span class="pz-chip">note</span>${title}</li>`
    const st = Object.hasOwn(NODE_WORD, n.status) ? n.status : 'todo'
    return `<li class="pz-node"><span class="pz-chip pz-ns-${st}">${NODE_WORD[st]}</span>${title}</li>`
  }

  /** Pure: level 3a. */
  function flowHtml({ project, flow } = {}, now) {
    const p = project || {}
    const f = flow || {}
    const st = Object.hasOwn(STATUS, f.status) ? f.status : 'open'
    const chips = `<span class="pz-chip pz-st-${st}">${STATUS[st]}</span>${f.solo ? '<span class="pz-chip">solo</span>' : ''}${f.archived ? '<span class="pz-chip">archived</span>' : ''}`
    const agent = f.agentSession ? `<a class="link" href="${esc(hrefOf({ id: p.id, kind: 'agent', sub: f.agentSession }))}">${esc(f.agent)}</a>` : esc(f.agent)
    const ages = [f.createdAt ? `created ${esc(age(f.createdAt, now))}` : '', f.updatedAt ? `updated ${esc(age(f.updatedAt, now))}` : ''].filter(Boolean)
    const nodes = list(f.nodes)
    const story = list(f.story)
    const link = f.pr && typeof f.pr.url === 'string' && /^https:\/\//.test(f.pr.url)
    const pr = link
      ? `<p class="pz-meta"><a class="link" href="${esc(f.pr.url)}" target="_blank" rel="noopener noreferrer">Pull request${num(f.pr.number) > 0 ? ` #${num(f.pr.number)}` : ''}</a>${f.pr.state ? ` (${esc(f.pr.state)})` : ''}</p>`
      : ''
    const extras = [f.hasPage ? 'This flow has a page.' : '', num(f.shots) > 0 ? `${plural(num(f.shots), 'screenshot')}.` : ''].filter(Boolean)
    return `<div class="pz-page">${crumbs(p, f.title)}${bannerHtml(p)}` +
      `<header class="pz-head"><h2 class="pz-title">${esc(f.title)}</h2>${chips}</header>` +
      `<p class="pz-meta">Agent: ${agent || 'none'}${ages.length ? ` · ${ages.join(' · ')}` : ''}</p>` +
      (f.why ? `<p class="pz-text">${esc(f.why)}</p>` : '') +
      `<h3 class="pz-h">Steps</h3>${nodes.length ? `<ol class="pz-nodes">${nodes.map(nodeHtml).join('')}</ol>` : '<p class="pz-muted">No steps yet.</p>'}` +
      (story.length ? `<h3 class="pz-h">Story</h3><ul class="pz-story">${story.map(s => `<li><b>${esc(s.who)}</b> ${esc(s.did)}${s.why ? ` <span class="pz-muted">${esc(s.why)}</span>` : ''}</li>`).join('')}</ul>` : '') +
      (f.summary ? `<h3 class="pz-h">Summary</h3><p class="pz-text">${esc(f.summary)}</p>` : '') +
      pr + (extras.length ? `<p class="pz-muted">${extras.join(' ')} Open them from the project itself.</p>` : '') + '</div>'
  }

  // ═══ level 3b: one agent's steps ═══

  const KINDS = new Set(['action', 'said', 'asked', 'message'])

  /** Pure: the one line of a step. `canRaw` draws Show raw (this PC only; the phone has no raw line at all). */
  function lineHtml(s, canRaw) {
    const clock = window.AllProjects.clock(s.t)
    const time = clock ? `<time class="pz-time">${esc(clock)}</time>` : '<span class="pz-time"></span>'
    let body
    if (s.kind === 'action') {
      const res = s.running ? '<span class="pz-res pz-muted">running…</span>'
        : s.failed ? `<span class="pz-res pz-failed">failed${s.result ? `: ${esc(s.result)}` : ''}</span>`
        : s.result ? `<span class="pz-res">${esc(s.result)}</span>` : ''
      body = `<span class="pz-label">${esc(s.label)}</span>${res}`
    } else {
      const who = s.kind === 'message' ? `From ${esc(s.from || 'another agent')}` : s.kind === 'asked' ? 'You' : 'Agent'
      body = `<span class="pz-who">${who}</span><span class="pz-words">${esc(s.text)}</span>`
    }
    const raw = canRaw ? `<button type="button" class="pz-rawbtn" data-pz-raw="${num(s.seq)}" aria-expanded="false">Show raw</button>` : ''
    return `<div class="pz-line">${time}${body}${raw}</div>`
  }

  /** Pure: one step, with its (closed, empty) box for the raw line. */
  function stepHtml(s, canRaw) {
    const kind = KINDS.has(s.kind) ? s.kind : 'said'
    return `<li class="pz-step pz-${kind}" data-pz-step="${num(s.seq)}">${lineHtml(s, canRaw)}<div class="pz-rawbox" data-pz-rawbox hidden></div></li>`
  }

  /** Pure: what sits above the first step. It can take focus, so focus has a home when Load earlier goes away. */
  function topHtml({ more, cutOff } = {}) {
    const inner = more ? '<button type="button" class="ap-btn" data-pz-earlier>Load earlier</button>' : cutOff ? '<p class="pz-muted">Earlier steps are not kept.</p>' : ''
    return `<div class="pz-top" data-pz-top tabindex="-1">${inner}</div>`
  }

  /** Pure: level 3b without its steps: the live half adds them to the list one by one, so a refresh keeps scroll. */
  function stepsFrame({ project, session, unread, more, cutOff } = {}) {
    const p = project || {}
    const s = session || {}
    return `<div class="pz-page">${crumbs(p, s.name || 'Agent')}${bannerHtml(p)}` +
      `<header class="pz-head"><h2 class="pz-title">${esc(s.name || 'Agent')}</h2>${s.ended ? '<span class="pz-chip">session ended</span>' : ''}</header>` +
      (unread ? '<p class="pz-muted" role="status">The steps cannot be read right now.</p>' : '') +
      `${topHtml({ more, cutOff })}<ol class="pz-steps" data-pz-steps></ol></div>`
  }

  // ═══ level 4: the raw line ═══

  /** Pure: a raw line as indented JSON; as it is when it does not parse (a cut line never does). */
  function pretty(text) {
    try {
      return JSON.stringify(JSON.parse(text), null, 2)
    } catch {
      return String(text ?? '')
    }
  }

  function rawPart(title, part) {
    if (!part) return ''
    const note = part.cut ? `<p class="pz-muted">Cut at ${RAW_KB} KB: the full line is ${Math.round(num(part.size) / 1024)} KB.</p>` : ''
    return `<h4 class="pz-rawh">${title}</h4><pre class="pz-pre" tabindex="0">${esc(pretty(part.text))}</pre>${note}`
  }

  /** Pure: the unfolded raw line of a step: the call first, then its result; or one line saying why there is none. */
  function rawHtml(raw) {
    if (!raw || raw.error || !raw.call) return `<p class="pz-muted" role="status">${esc(raw?.error || 'This step can no longer be read.')}</p>`
    return rawPart(raw.result ? 'The call' : 'The line', raw.call) + rawPart('Its result', raw.result)
  }

  // ═══ shared ═══

  /** Pure: steps kept by their number, in order; an incoming step replaces the one with its number. */
  function mergeSteps(have, incoming) {
    const by = new Map()
    for (const s of [...(Array.isArray(have) ? have : []), ...(Array.isArray(incoming) ? incoming : [])]) {
      if (s && Number.isFinite(s.seq)) by.set(s.seq, s)
    }
    return [...by.values()].sort((a, b) => a.seq - b.seq)
  }

  /** Pure: what is not there. */
  function goneHtml(what, project) {
    if (what === 'project') return '<div class="pz-page"><p role="status">This project is no longer in the list.</p><p><a class="link" href="#/projects">All projects</a></p></div>'
    return `<div class="pz-page">${crumbs(project)}<p role="status">Not found in this project.</p>` +
      `<p><a class="link" href="${esc(hrefOf({ id: project?.id }))}">Back to ${esc(project?.name || 'the project')}</a></p></div>`
  }

  const waitHtml = () => '<div class="pz-page"><p class="ap-wait" role="status">Reading…</p></div>'

  window.ProjectZoom = { hrefOf, crumbs, bannerHtml, projectHtml, flowHtml, stepsFrame, topHtml, stepHtml, lineHtml, rawHtml, pretty, mergeSteps, goneHtml, waitHtml }
})()
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test test/project-zoom-ui.test.mjs`
Expected: PASS, 0 fail.

- [ ] **Step 5: Add the file to the check list**

Run the helper with `NAME=public/project-zoom.js`, then `node --test test/check-list.test.mjs test/copy.test.mjs && node tools/check.mjs`.
Expected: PASS, and `377 files checked.`

- [ ] **Step 6: Leave the work unstaged for the controller**

The controller commits `public/project-zoom.js test/project-zoom-ui.test.mjs package.json` with the subject
`Draw one project, one flow, the steps of an agent and a raw line as pure markup`.

---

### Task 6: Open the zoom pages from a card, keep them fresh, and unfold a raw line

**Files:**
- Create: `public/project-zoom-live.js`, `public/project-zoom.css`
- Modify: `public/shell.js` (`resolve`, `show`, the route list in the header comment), `public/index.html` (one stylesheet, two scripts), `public/all-projects.js` (a card's name is a link; `open` hands a zoom address over)
- Test: `test/project-zoom-live.test.mjs` (new); `test/all-projects-ui.test.mjs` and `test/shell.test.mjs` (adjust what the changes move)
- Modify: `package.json` (`checkList`, `public/project-zoom-live.js`)

**Interfaces:**
- Consumes: `window.ProjectZoom` (Task 5, every function and hook listed there); the routes of Task 4; `window.ProjectMenu.switchTo({ id, name })` (`public/project-menu.js`); `window.Shell.setTitle(text, term)`, `window.Shell.setStatus(html)`.
- Produces:
  - `window.ProjectZoom.open(section, { id, kind, sub })` and `window.ProjectZoom.close()`.
  - `Shell.resolve('#/projects/<id>[/flow/<flowId> | /agent/<sessionId>]') -> { view: 'projects', params: { zoom: { id, kind, sub } }, redirect: null }`; the shell calls `AllProjects.open({ zoom })` for it and `AllProjects.open(query)` as before for `#/projects`.
  - `AllProjects.open({ zoom })` stops the list's poll and calls `ProjectZoom.open(<the #projectsView section>, zoom)`; `AllProjects.open()` without it closes the zoom pages and draws the list; `AllProjects.close()` closes both.
  - A card's name is `<a class="link" href="#/projects/<id>" data-ap-look="<id>">`, and keeps focus over a redraw like the card's other controls.

- [ ] **Step 1: Write the failing tests**

Create `test/project-zoom-live.test.mjs`:

```js
// Tests for the live half of the zoom pages (public/project-zoom-live.js) and their place in the shell and on the
// All projects page (spec docs/superpowers/specs/2026-12-23-all-projects-design.md, section 4). Browser scripts in
// a vm; the live half runs against a small fake document, so what it ASKS the server for is what is tested. How it
// looks and scrolls is the browser check's (Task 9).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
const read = f => fs.readFileSync(path.join(PUBLIC, f), 'utf8')

test('the shell routes the zoom addresses to the projects view, ids decoded', () => {
  const w = {}
  vm.runInNewContext(read('shell.js'), { window: w })
  const r = h => w.Shell.resolve(h)
  assert.deepEqual(JSON.parse(JSON.stringify(r('#/projects/side'))), { view: 'projects', params: { zoom: { id: 'side', kind: null, sub: null } }, redirect: null })
  assert.deepEqual(JSON.parse(JSON.stringify(r('#/projects/side/flow/f-1').params)), { zoom: { id: 'side', kind: 'flow', sub: 'f-1' } })
  assert.deepEqual(JSON.parse(JSON.stringify(r('#/projects/side/agent/a%20b').params)), { zoom: { id: 'side', kind: 'agent', sub: 'a b' } })
  assert.deepEqual(JSON.parse(JSON.stringify(r('#/projects/side/').params)), { zoom: { id: 'side', kind: null, sub: null } })
  assert.equal(r('#/projects').view, 'projects')
  assert.equal(r('#/projects').params.zoom, undefined)
  assert.equal(w.Shell.railFor(r('#/projects/side/agent/a')), 'projects') // All projects stays lit in the rail
  for (const bad of ['#/projects/side/other/x', '#/projects/side/flow', '#/projects/side/flow/a/b']) assert.equal(r(bad).redirect, '#/', bad)
  const src = read('shell.js')
  assert.match(src, /else if \(r\.view === 'projects'\) page\?\.open\?\.\(r\.params\.zoom \? \{ zoom: r\.params\.zoom \} : r\.params\.query \|\| \{\}\)/)
})

test('the page loads the zoom styles and both scripts, after the All projects script', () => {
  const html = read('index.html')
  assert.match(html, /<link rel="stylesheet" href="project-zoom\.css">/)
  const at = s => html.indexOf(s)
  assert.ok(at('<script src="all-projects.js"></script>') > 0)
  assert.ok(at('<script src="all-projects.js"></script>') < at('<script src="project-zoom.js"></script>'))
  assert.ok(at('<script src="project-zoom.js"></script>') < at('<script src="project-zoom-live.js"></script>'))
})

/** A window for the live half: a section that records its markup, a fetch that answers from a table, manual timers. */
function world(table) {
  const asked = []
  const timers = []
  const list = { lastElementChild: null, firstElementChild: null, querySelector: () => null, insertAdjacentHTML: () => {} }
  const section = {
    innerHTML: '', listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn },
    contains: () => false,
    querySelector: sel => (sel === '[data-pz-steps]' ? list : null),
    querySelectorAll: () => [],
  }
  const w = {
    document: { activeElement: null, getElementById: id => (id === 'projectsView' ? section : null), createElement: () => ({ content: { firstElementChild: null } }), scrollingElement: { scrollTop: 0 } },
    innerHeight: 800,
    setInterval: (fn, ms) => (timers.push({ fn, ms }), timers.length),
    clearInterval: id => { if (timers[id - 1]) timers[id - 1].cleared = true },
    getComputedStyle: () => ({ overflowY: 'visible' }),
    Shell: { ago: () => 'now', setTitle: (...a) => asked.push(['title', ...a]), setStatus: s => asked.push(['status', s]) },
    ProjectMenu: { switchTo: p => asked.push(['switch', { ...p }]) }, // a copy: an object made in the vm has another prototype
  }
  const fetch = async url => {
    asked.push(['get', url])
    const hit = table[url] ?? table[url.split('?')[0]]
    if (!hit) return { status: 500, json: async () => ({}) }
    return { status: hit.status ?? 200, json: async () => hit.json ?? {} }
  }
  const ctx = { window: w, fetch, console }
  for (const f of ['all-projects.js', 'project-zoom.js', 'project-zoom-live.js']) vm.runInNewContext(read(f), ctx)
  const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)) }
  return { w, section, asked, timers, settle, gets: () => asked.filter(a => a[0] === 'get').map(a => a[1]) }
}
const SIDE = { id: 'side', name: 'Side', watched: false, missing: false }

test('one project: three reads, a redraw every 10 seconds, the title is the project', async () => {
  const t = world({
    '/api/all-projects': { json: { builtAt: 'x', projects: [{ id: 'side', name: 'Side', state: 'idle', done: {}, cost: { counting: true } }], noticed: [], totals: {} } },
    '/api/lens/side/agents': { json: { project: SIDE, agents: [] } },
    '/api/lens/side/flows': { json: { project: SIDE, open: [], done: [], left: 0, invalid: 0 } },
  })
  t.w.ProjectZoom.open(t.section, { id: 'side', kind: null, sub: null })
  assert.match(t.section.innerHTML, /Reading…/)
  await t.settle()
  assert.deepEqual(t.gets().sort(), ['/api/all-projects', '/api/lens/side/agents', '/api/lens/side/flows'])
  assert.match(t.section.innerHTML, /Read-only: you are looking, not acting/)
  assert.match(t.section.innerHTML, /No agent online\./)
  assert.deepEqual(t.timers.map(x => x.ms), [10_000])
  assert.ok(t.asked.some(a => a[0] === 'title' && a[1] === 'Side' && a[2] === 'projects'))
  assert.ok(t.asked.some(a => a[0] === 'status' && a[1] === ''))
  t.w.ProjectZoom.close()
  assert.equal(t.timers[0].cleared, true)
})

test('a project that left the list, and a flow the project does not have, say so with the way back', async () => {
  const gone = world({ '/api/lens/side/agents': { status: 404, json: { what: 'project' } }, '/api/lens/side/flows': { status: 404, json: { what: 'project' } }, '/api/all-projects': { json: {} } })
  gone.w.ProjectZoom.open(gone.section, { id: 'side', kind: null, sub: null })
  await gone.settle()
  assert.match(gone.section.innerHTML, /This project is no longer in the list\./)
  const item = world({ '/api/lens/side/flow': { status: 404, json: { what: 'item', project: SIDE } } })
  item.w.ProjectZoom.open(item.section, { id: 'side', kind: 'flow', sub: 'f 1' })
  await item.settle()
  assert.deepEqual(item.gets(), ['/api/lens/side/flow?id=f%201'])
  assert.match(item.section.innerHTML, /Not found in this project\./)
  assert.match(item.section.innerHTML, /Back to Side/)
})

test('an agent: the newest page first, then only what changed since the cursor, every 5 seconds', async () => {
  const page = cursor => ({ json: { project: SIDE, found: true, session: { sessionId: 'a', name: 'Agent a', ended: false }, unread: false, steps: [], earliest: null, more: false, first: null, cursor, cutOff: false } })
  const t = world({ '/api/lens/side/steps?session=a': page(41), '/api/lens/side/steps?session=a&since=41': page(44), '/api/lens/side/steps?session=a&since=44': page(44) })
  t.w.ProjectZoom.open(t.section, { id: 'side', kind: 'agent', sub: 'a' })
  await t.settle()
  assert.deepEqual(t.timers.map(x => x.ms), [5000])
  assert.match(t.section.innerHTML, /<ol class="pz-steps" data-pz-steps><\/ol>/)
  t.timers[0].fn()
  await t.settle()
  t.timers[0].fn()
  await t.settle()
  assert.deepEqual(t.gets(), ['/api/lens/side/steps?session=a', '/api/lens/side/steps?session=a&since=41', '/api/lens/side/steps?session=a&since=44'])
})

test('a cursor that went backwards (the server started again) reads the newest page afresh', async () => {
  const page = cursor => ({ json: { project: SIDE, found: true, session: { sessionId: 'a', name: 'Agent a', ended: false }, unread: false, steps: [], earliest: null, more: false, first: null, cursor, cutOff: false } })
  const t = world({ '/api/lens/side/steps?session=a': page(41), '/api/lens/side/steps?session=a&since=41': page(3) })
  t.w.ProjectZoom.open(t.section, { id: 'side', kind: 'agent', sub: 'a' })
  await t.settle()
  t.timers[0].fn()
  await t.settle()
  t.timers[0].fn()
  await t.settle()
  assert.deepEqual(t.gets().slice(-1), ['/api/lens/side/steps?session=a'])
})

test('a read that comes back after the page closed draws nothing', async () => {
  const t = world({ '/api/lens/side/steps?session=a': { json: { project: SIDE, found: true, session: { sessionId: 'a', name: 'Agent a', ended: false }, unread: false, steps: [], cursor: 1 } } })
  t.w.ProjectZoom.open(t.section, { id: 'side', kind: 'agent', sub: 'a' })
  t.w.ProjectZoom.close()
  t.section.innerHTML = 'the list'
  await t.settle()
  assert.equal(t.section.innerHTML, 'the list')
})

test('Switch to this project hands over to the existing switch; nothing else on these pages changes anything', async () => {
  const t = world({
    '/api/all-projects': { json: { projects: [] } },
    '/api/lens/side/agents': { json: { project: SIDE, agents: [] } },
    '/api/lens/side/flows': { json: { project: SIDE, open: [], done: [], left: 0, invalid: 0 } },
  })
  t.w.ProjectZoom.open(t.section, { id: 'side', kind: null, sub: null })
  await t.settle()
  const button = { dataset: { pzSwitch: 'side' } }
  t.section.listeners.click({ target: { closest: sel => (sel === '[data-pz-switch]' ? button : null) } })
  assert.deepEqual(t.asked.filter(a => a[0] === 'switch'), [['switch', { id: 'side', name: 'Side' }]])
  const src = read('project-zoom-live.js')
  assert.doesNotMatch(src, /method:\s*'(POST|PUT|PATCH|DELETE)'/)
  assert.equal((src.match(/fetch\(/g) || []).length, 1) // ONE place asks the server, and it only reads
})

test('All projects hands a zoom address to the zoom pages and takes the section back for the list', async () => {
  const t = world({ '/api/all-projects': { json: { builtAt: null } } })
  const calls = []
  const real = { open: t.w.ProjectZoom.open, close: t.w.ProjectZoom.close }
  t.w.ProjectZoom.open = (el, z) => calls.push(['open', el === t.section, z])
  t.w.ProjectZoom.close = () => calls.push(['close'])
  t.w.AllProjects.open({ zoom: { id: 'side', kind: null, sub: null } })
  assert.deepEqual(calls, [['open', true, { id: 'side', kind: null, sub: null }]])
  assert.equal(t.timers.filter(x => !x.cleared).length, 0) // the list does not poll under a zoom page
  t.w.AllProjects.open({})
  assert.deepEqual(calls.at(-1), ['close'])
  assert.deepEqual(t.timers.filter(x => !x.cleared).map(x => x.ms), [10_000])
  t.w.AllProjects.close()
  assert.deepEqual(calls.at(-1), ['close'])
  assert.equal(t.timers.filter(x => !x.cleared).length, 0)
  Object.assign(t.w.ProjectZoom, real)
})

test('a card name is the way in, and keeps focus over a redraw like the other controls', () => {
  const w = {}
  for (const f of ['shell.js', 'all-projects.js']) vm.runInNewContext(read(f), { window: w })
  const h = w.AllProjects.cardHtml({ id: 'side', name: 'Side <2>', watched: false, state: 'idle', done: {}, cost: { counting: true }, problems: [] }, Date.now())
  assert.match(h, /<h2 class="ap-name"><a class="link" href="#\/projects\/side" data-ap-look="side">Side &lt;2&gt;<\/a><\/h2>/)
  const src = read('all-projects.js')
  assert.match(src, /\['apSwitch', 'apAdd', 'apOpen', 'apLook'\]/)
  assert.match(src, /apLook: '\[data-ap-look\]'/)
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test test/project-zoom-live.test.mjs`
Expected: FAIL: the shell does not route the zoom addresses, and `project-zoom-live.js` does not exist.

- [ ] **Step 3: Route the zoom addresses in `public/shell.js`**

(a) In `resolve`, directly below the line `if (bank) return route('bank', { id: decode(bank[1]), mode: bank[2] || null })`, add:

```js
    // one project of All projects, one of its flows or one of its agents (project-zoom.js): the view stays `projects`
    const zoom = /^#\/projects\/([^/?#]+)(?:\/(flow|agent)\/([^/?#]+))?\/?$/.exec(h)
    if (zoom) return route('projects', { zoom: { id: decode(zoom[1]), kind: zoom[2] || null, sub: zoom[3] ? decode(zoom[3]) : null } })
```

(b) In `show`, directly below the line `else if (r.view === 'bank') page?.open?.(r.params.id, r.params.mode)`, add:

```js
    else if (r.view === 'projects') page?.open?.(r.params.zoom ? { zoom: r.params.zoom } : r.params.query || {})
```

(c) In the header comment's list of routes (the line that has `#/projects (every project at once)`), write it as `#/projects[/<id>[/flow/<flowId> | /agent/<sessionId>]] (every project at once, then one of them read only)`.

- [ ] **Step 4: Load the files in `public/index.html`**

Below `<link rel="stylesheet" href="all-projects.css">` add `<link rel="stylesheet" href="project-zoom.css">`.
Below `<script src="all-projects.js"></script>` add, on two lines, `<script src="project-zoom.js"></script>` and `<script src="project-zoom-live.js"></script>`.

- [ ] **Step 5: Change `public/all-projects.js`**

(a) In the header comment, replace the sentence that starts `⚠️ Until the zoom path lands` (to the end of that paragraph) with:
`A card's NAME opens the project read only (#/projects/<id>, project-zoom.js draws it in this same section). The watched project's card also opens its Agents page, and any other card offers the switch.`
and in the focus sentence add `data-ap-look` to the hooks it names.

(b) In `cardHtml`, replace the `head` line with:

```js
    const look = `<a class="link" href="#/projects/${esc(encodeURIComponent(String(c.id ?? '')))}" data-ap-look="${esc(c.id)}">${esc(c.name)}</a>`
    const head = `<header class="ap-head"><h2 class="ap-name">${look}</h2><span class="ap-tag">${c.watched ? 'watched' : 'not watched'}</span></header>`
```

(c) In `focusKey`, the list becomes `['apSwitch', 'apAdd', 'apOpen', 'apLook']`; in `refocus`, the map becomes
`{ apSwitch: '[data-ap-switch]', apAdd: '[data-ap-add]', apOpen: '[data-ap-open]', apLook: '[data-ap-look]' }`.

(d) Replace the functions `open` and `close` with:

```js
  let bound = false
  /** The list stops: no poll, and a read on its way is dropped. */
  function stopList() {
    token++
    window.clearInterval(timer)
    timer = null
    drawn = null
  }
  /**
   * `arg.zoom` is a zoom address ({ id, kind, sub }, shell.js resolve): the zoom pages draw in THIS section
   * (project-zoom-live.js), so the list stops first. Anything else is the list itself, which takes the section back.
   */
  function open(arg) {
    const el = root()
    if (arg && arg.zoom) {
      stopList()
      return window.ProjectZoom?.open?.(el, arg.zoom)
    }
    window.ProjectZoom?.close?.()
    if (el && !bound) {
      el.addEventListener('click', onClick)
      bound = true
    }
    token++
    drawn = null
    waitShown = null
    statusShown = null // the shell blanks the status line on every view change, before this page opens
    paint()
    load()
    window.clearInterval(timer)
    timer = window.setInterval(load, POLL_MS)
  }
  function close() {
    stopList()
    window.ProjectZoom?.close?.()
  }
```

(the existing `let bound = false` line above the old `open` is replaced by the one in this block, not repeated.)

- [ ] **Step 6: Write `public/project-zoom-live.js`**

```js
// The zoom pages of All projects, the LIVE half: it reads lens-zoom-routes.mjs and draws with project-zoom.js in
// the All projects section (all-projects.js hands it over for a zoom address). Spec:
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 4.
//
//   ProjectZoom.open(section, { id, kind, sub })   kind: null (one project), 'flow' or 'agent'; sub: its id
//   ProjectZoom.close()
//
// READ ONLY: one function asks the server (get), and it only reads. The one thing that changes anything is Switch
// to this project, handed to the existing switch (project-menu.js switchTo).
// ONLY WHILE OPEN: a project or a flow is read every 10 seconds, an agent's steps every 5; close() stops both, so
// a transcript is scanned only while a page asks for it. A read that comes back after the page closed is dropped.
// AN AGENT'S STEPS ARE ADDED, NOT REDRAWN: the first read draws the newest page; later reads ask only for what
// changed since the cursor and add or replace single lines, so scroll, focus and an unfolded raw line stay. The
// page follows the newest step only while its last step is in view.
// ⚠️ A CURSOR THAT WENT BACKWARDS means the server started again and numbers its steps afresh: the page reads the
// newest page again instead of waiting for ever on a cursor the server will never pass.
// ⚠️ THE RAW LINE is asked for only when Show raw is pressed, and drawn escaped (project-zoom.js rawHtml).
;(() => {
  if (!window.document || !window.ProjectZoom) return
  const Z = window.ProjectZoom
  const doc = window.document
  const PAGE_MS = 10_000
  const STEPS_MS = 5000
  const OFF = 'The dashboard is not answering.'

  let el = null // the section the pages are drawn in
  let at = null // { id, kind, sub }: the level on the page; null when closed
  let token = 0 // a read that comes back after the page closed or moved on is dropped
  let timer = null
  let busy = false // one read of the page at a time: a slow one is not stacked
  let shown = '' // the markup of a project or flow page on the page now, so an unchanged page is not written again
  let state = null // a project page: its last good read; an agent page: { ready, cursor, earliest, cutOff, lines }
  let project = null // the project of the page, as the last read named it: Switch needs its name
  let bound = null

  const enc = s => encodeURIComponent(String(s ?? ''))
  const api = (what, query = '') => `/api/lens/${enc(at.id)}/${what}${query}`
  /** The ONE place that asks the server. It only reads. */
  async function get(url) {
    const r = await fetch(url, { cache: 'no-store' })
    let json = {}
    try {
      json = (await r.json()) || {}
    } catch {
      json = {}
    }
    return { status: r.status, json }
  }

  /** The control that has the focus, so it can have it back after a redraw: its href, or its data-pz hook. */
  function focusKey() {
    const a = doc.activeElement
    if (!a || !el?.contains(a)) return null
    const href = a.getAttribute?.('href')
    if (href) return `a[href="${href.replace(/"/g, '\\"')}"]`
    if (a.dataset?.pzSwitch !== undefined) return '[data-pz-switch]'
    return null
  }
  function write(html) {
    if (html === shown) return
    const key = focusKey()
    el.innerHTML = html
    shown = html
    if (key) el.querySelector(key)?.focus?.({ preventScroll: true })
  }
  function gone(what, project) {
    window.clearInterval(timer) // nothing more to read here
    timer = null
    write(Z.goneHtml(what, project))
  }
  function named(p) {
    project = p || project
    window.Shell?.setTitle(project?.name || 'Project', 'projects')
  }

  // ═══ one project, one flow ═══

  async function loadProject() {
    if (busy) return
    busy = true
    const mine = token
    try {
      const [all, agents, flows] = await Promise.all([get('/api/all-projects'), get(api('agents')), get(api('flows'))])
      if (mine !== token) return
      if (agents.status === 404 || flows.status === 404) return gone('project')
      if (agents.status !== 200 || flows.status !== 200) throw new Error('read')
      const card = (Array.isArray(all.json.projects) ? all.json.projects : []).find(c => c.id === at.id) || null
      state = { project: agents.json.project, card, agents: agents.json.agents, flows: flows.json }
      named(state.project)
      write(Z.projectHtml(state, Date.now()))
    } catch {
      if (mine !== token) return
      write(state ? Z.projectHtml({ ...state, failed: true }, Date.now()) : `<div class="pz-page"><p class="ap-wait" role="status">${OFF}</p></div>`)
    } finally {
      if (mine === token) busy = false
    }
  }

  async function loadFlow() {
    if (busy) return
    busy = true
    const mine = token
    try {
      const r = await get(api('flow', `?id=${enc(at.sub)}`))
      if (mine !== token) return
      if (r.status === 404) return gone(r.json.what === 'project' ? 'project' : 'item', r.json.project)
      if (r.status !== 200) throw new Error('read')
      state = r.json
      named(state.project)
      write(Z.flowHtml(state, Date.now()))
    } catch {
      if (mine !== token) return
      if (!state) write(`<div class="pz-page"><p class="ap-wait" role="status">${OFF}</p></div>`)
    } finally {
      if (mine === token) busy = false
    }
  }

  // ═══ one agent's steps ═══

  const listEl = () => el?.querySelector('[data-pz-steps]')
  /** The element that scrolls the page: the nearest ancestor that scrolls, else the document's own. */
  function scroller() {
    for (let n = el; n; n = n.parentElement) {
      const y = window.getComputedStyle?.(n)?.overflowY
      if ((y === 'auto' || y === 'scroll') && n.scrollHeight > n.clientHeight) return n
    }
    return doc.scrollingElement || doc.documentElement
  }
  /** The last step is in view (or there is none yet): new steps may pull the page down with them. */
  function following(list) {
    const last = list.lastElementChild
    return !last || last.getBoundingClientRect().bottom <= window.innerHeight + 120
  }
  /** Add or replace single lines. Steps older than the first one on the page wait for Load earlier. */
  function apply(steps) {
    const list = listEl()
    if (!list || !Array.isArray(steps) || !steps.length) return
    const follow = following(list)
    for (const s of steps) {
      if (!s || !Number.isFinite(s.seq)) continue
      const line = Z.lineHtml(s, true)
      const li = list.querySelector(`[data-pz-step="${Number(s.seq)}"]`)
      if (li) {
        if (state.lines.get(s.seq) === line) continue
        const old = li.querySelector('.pz-line')
        const hadFocus = old?.contains(doc.activeElement)
        const open = !li.querySelector('[data-pz-rawbox]')?.hidden
        old?.insertAdjacentHTML('afterend', line)
        old?.remove()
        const btn = li.querySelector('[data-pz-raw]')
        if (btn && open) {
          btn.setAttribute('aria-expanded', 'true')
          btn.textContent = 'Hide raw'
        }
        if (hadFocus) btn?.focus?.({ preventScroll: true })
      } else if (state.earliest === null || s.seq >= state.earliest) {
        list.insertAdjacentHTML('beforeend', Z.stepHtml(s, true))
        if (state.earliest === null) state.earliest = s.seq
      } else continue // older than the first step on the page: it comes with Load earlier
      state.lines.set(s.seq, line)
    }
    if (follow) list.lastElementChild?.scrollIntoView?.({ block: 'end' })
  }

  async function loadSteps() {
    if (busy) return
    busy = true
    const mine = token
    const first = !state?.ready
    try {
      const r = await get(api('steps', `?session=${enc(at.sub)}${first ? '' : `&since=${state.cursor}`}`))
      if (mine !== token) return
      if (r.status === 404) return gone(r.json.what === 'project' ? 'project' : 'item', r.json.project)
      if (r.status !== 200) throw new Error('read')
      const j = r.json
      const cursor = Number(j.cursor) || 0
      // the server started again and numbers its steps afresh: read the newest page again
      if (!first && cursor < state.cursor) {
        state = null
        return
      }
      if (first || !!j.unread !== state.unread || !!j.session?.ended !== state.ended) {
        // the frame is drawn on the first read, and again only when the session ended or became readable
        const kept = first ? [] : [...state.lines.keys()]
        el.innerHTML = Z.stepsFrame({ project: j.project, session: j.session, unread: j.unread, more: first ? j.more : state.more, cutOff: first ? j.cutOff : state.cutOff })
        state = { ready: true, cursor, earliest: first ? j.earliest ?? null : state.earliest, more: first ? !!j.more : state.more, cutOff: first ? !!j.cutOff : state.cutOff, unread: !!j.unread, ended: !!j.session?.ended, lines: new Map(), steps: first ? [] : state.steps }
        named(j.project)
        if (!first) apply(state.steps.filter(s => kept.includes(s.seq)))
      }
      state.steps = Z.mergeSteps(state.steps, j.steps)
      apply(j.steps)
      state.cursor = j.unread ? state.cursor : cursor
      if (first) listEl()?.lastElementChild?.scrollIntoView?.({ block: 'end' })
    } catch {
      if (mine !== token) return
      if (!state?.ready) el.innerHTML = `<div class="pz-page"><p class="ap-wait" role="status">${OFF}</p></div>`
    } finally {
      if (mine === token) busy = false
    }
  }

  /** Load earlier: the page before the first step shown, put above it; the page stays where it was. */
  async function earlier() {
    if (!state?.ready || state.earliest === null) return
    const mine = token
    let r
    try {
      r = await get(api('steps', `?session=${enc(at.sub)}&before=${state.earliest}`))
    } catch {
      return
    }
    if (mine !== token || r.status !== 200 || !state?.ready) return
    const list = listEl()
    const steps = (Array.isArray(r.json.steps) ? r.json.steps : []).filter(s => s && Number.isFinite(s.seq) && s.seq < state.earliest)
    const anchor = list?.firstElementChild
    const scroll = scroller()
    const before = anchor ? anchor.getBoundingClientRect().top : 0
    list?.insertAdjacentHTML('afterbegin', steps.map(s => Z.stepHtml(s, true)).join(''))
    for (const s of steps) state.lines.set(s.seq, Z.lineHtml(s, true))
    state.steps = Z.mergeSteps(state.steps, steps)
    if (anchor && scroll) scroll.scrollTop += anchor.getBoundingClientRect().top - before
    if (steps.length) state.earliest = steps[0].seq
    state.more = !!r.json.more && steps.length > 0
    state.cutOff = state.cutOff || !!r.json.cutOff
    const top = el.querySelector('[data-pz-top]')
    top?.insertAdjacentHTML('afterend', Z.topHtml({ more: state.more, cutOff: state.cutOff }))
    top?.remove()
    const next = el.querySelector('[data-pz-top]')
    ;(next?.querySelector('[data-pz-earlier]') || next)?.focus?.({ preventScroll: true })
  }

  /** Show raw: unfold the line behind a step in place; press again to fold it. Asked for once per step. */
  async function toggleRaw(btn) {
    const li = btn.closest('[data-pz-step]')
    const box = li?.querySelector('[data-pz-rawbox]')
    if (!box) return
    const open = box.hidden
    box.hidden = !open
    btn.setAttribute('aria-expanded', open ? 'true' : 'false')
    btn.textContent = open ? 'Hide raw' : 'Show raw'
    if (!open || box.dataset.loaded === '1') return
    const mine = token
    box.innerHTML = '<p class="pz-muted" role="status">Reading…</p>'
    try {
      const r = await get(api('raw', `?session=${enc(at.sub)}&seq=${Number(btn.dataset.pzRaw)}`))
      if (mine !== token) return
      box.innerHTML = Z.rawHtml(r.status === 200 ? r.json : { error: r.json.error || 'This step can no longer be read.' })
      box.dataset.loaded = '1' // a line that is gone stays gone: asking again would say the same
    } catch {
      if (mine === token) box.innerHTML = Z.rawHtml({ error: OFF }) // not marked loaded: pressing again tries again
    }
  }

  function onClick(e) {
    if (!at) return // the list is on the page (all-projects.js); these hooks are not its own
    const t = e.target
    const sw = t.closest?.('[data-pz-switch]')
    if (sw) return void window.ProjectMenu?.switchTo?.({ id: at.id, name: project?.name || at.id })
    const raw = t.closest?.('[data-pz-raw]')
    if (raw) return void toggleRaw(raw)
    if (t.closest?.('[data-pz-earlier]')) return void earlier()
  }

  function close() {
    token++
    window.clearInterval(timer)
    timer = null
    at = null
    state = null
    project = null
    busy = false
    shown = ''
  }

  function open(section, params) {
    close()
    el = section
    if (!el || !params) return
    if (bound !== el) {
      el.addEventListener('click', onClick)
      bound = el
    }
    at = { id: String(params.id ?? ''), kind: params.kind === 'flow' || params.kind === 'agent' ? params.kind : null, sub: params.sub == null ? '' : String(params.sub) }
    write(Z.waitHtml())
    window.Shell?.setStatus('') // the list's own count is not this page's
    const load = at.kind === 'agent' ? loadSteps : at.kind === 'flow' ? loadFlow : loadProject
    load()
    timer = window.setInterval(load, at.kind === 'agent' ? STEPS_MS : PAGE_MS)
  }

  window.ProjectZoom.open = open
  window.ProjectZoom.close = close
})()
```

- [ ] **Step 7: Write `public/project-zoom.css`**

```css
/* The zoom pages of All projects (public/project-zoom.js): one project, one flow, one agent's steps and the raw
   line behind a step. Colours are the theme's own tokens (styles.css), so light and dark both work, and a state is
   never colour alone: every chip says its word. Shares .ap-btn, .ap-state, .ap-figs and .ap-problem with
   all-projects.css. */
.pz-page { display: flex; flex-direction: column; gap: 12px; padding: 4px 0 24px; max-width: 1100px; }
.pz-crumbs { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; font-size: 13px; color: var(--muted); }
.pz-crumbs [aria-current] { color: var(--ink); font-weight: 600; overflow-wrap: anywhere; }
.pz-sep { color: var(--muted); }
.pz-banner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; padding: 8px 12px; border: 1px solid var(--line); border-radius: var(--radius-card); background: var(--surface); }
.pz-readonly { margin: 0; font-size: 13px; color: var(--muted); }
.pz-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; }
.pz-title { margin: 0; font-size: 17px; font-weight: 600; overflow-wrap: anywhere; }
.pz-h { margin: 10px 0 0; font-size: 13px; font-weight: 600; color: var(--muted); }
.pz-h2 { margin: 6px 0 0; font-size: 12.5px; font-weight: 600; color: var(--muted); }
.pz-figs { border-top: 0; padding-top: 0; }
.pz-muted { color: var(--muted); }
.pz-page > p { margin: 0; font-size: 13px; }
.pz-meta { font-size: 12.5px; color: var(--muted); overflow-wrap: anywhere; }
.pz-text { font-size: 13.5px; color: var(--ink); white-space: pre-wrap; overflow-wrap: anywhere; }
.pz-list, .pz-nodes, .pz-story, .pz-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.pz-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 10px; padding: 8px 2px; border-bottom: 1px solid var(--line); font-size: 13.5px; }
.pz-row-name { font-weight: 600; overflow-wrap: anywhere; }
.pz-latest { font: 12px var(--mono); color: var(--muted); overflow-wrap: anywhere; }
.pz-chip { font: 11.5px var(--mono); padding: 1px 7px; border: 1px solid var(--line-strong); border-radius: 999px; color: var(--muted); white-space: nowrap; }
.pz-busy, .pz-st-done, .pz-ns-done { color: var(--ok); border-color: var(--ok); }
.pz-waiting, .pz-ns-doing { color: var(--warn); border-color: var(--warn); }
.pz-st-blocked, .pz-ns-blocked, .pz-failed { color: var(--bad); border-color: var(--bad); }
.pz-node { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 10px; padding: 6px 2px; border-bottom: 1px solid var(--line); font-size: 13.5px; }
.pz-node-title { overflow-wrap: anywhere; }
.pz-answer { flex-basis: 100%; font-size: 13px; color: var(--ink); white-space: pre-wrap; overflow-wrap: anywhere; }
.pz-story li { padding: 4px 2px; font-size: 13.5px; overflow-wrap: anywhere; }
.pz-top { min-height: 4px; }
.pz-top:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.pz-step { border-bottom: 1px solid var(--line); padding: 6px 2px; }
.pz-line { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto; gap: 4px 10px; align-items: baseline; font-size: 13.5px; }
.pz-time { font: 11.5px var(--mono); color: var(--muted); }
.pz-who { grid-column: 2; font-size: 11.5px; font-weight: 600; color: var(--muted); }
.pz-words { grid-column: 2; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--ink); }
.pz-label { grid-column: 2; font: 12.5px var(--mono); color: var(--ink); overflow-wrap: anywhere; }
.pz-res { grid-column: 2; font: 12px var(--mono); color: var(--muted); overflow-wrap: anywhere; border: 0; }
.pz-res.pz-failed { color: var(--bad); }
.pz-rawbtn { grid-column: 3; grid-row: 1; font: inherit; font-size: 12px; padding: 2px 8px; border-radius: 6px; border: 1px solid var(--line); background: transparent; color: var(--muted); cursor: pointer; }
.pz-rawbtn:hover { background: var(--inset); color: var(--ink); }
.pz-rawbtn:focus-visible, .pz-pre:focus-visible, .pz-page a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.pz-rawbox { margin: 8px 0 4px 54px; }
.pz-rawh { margin: 6px 0 4px; font-size: 12px; font-weight: 600; color: var(--muted); }
/* the raw line scrolls on its own, so a 256 KB line never makes the page that long */
.pz-pre { margin: 0; max-height: 360px; overflow: auto; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--inset); font: 12px/1.5 var(--mono); color: var(--ink); white-space: pre; tab-size: 2; }
@media (max-width: 720px) {
  .pz-line { grid-template-columns: 40px minmax(0, 1fr); }
  .pz-rawbtn { grid-column: 2; grid-row: auto; justify-self: start; }
  .pz-rawbox { margin-left: 0; }
}
```

- [ ] **Step 8: Run the tests, and fix the existing ones the changes moved**

Run: `node --test test/project-zoom-live.test.mjs test/project-zoom-ui.test.mjs test/all-projects-ui.test.mjs test/shell.test.mjs test/rail-groups.test.mjs test/copy.test.mjs`
Expected: the new file passes. In `test/all-projects-ui.test.mjs`, any expectation that pinned the card's name as plain text inside `<h2 class="ap-name">` now has the link around it, and the test of the page's header comment (if it quotes `Until the zoom path lands`) changes with the comment: update those expectations to the new markup, keep what they prove. Then all six files PASS, 0 fail.

- [ ] **Step 9: Add the file to the check list**

Run the helper with `NAME=public/project-zoom-live.js`, then `node --test test/check-list.test.mjs && node tools/check.mjs`.
Expected: PASS, and `378 files checked.`

- [ ] **Step 10: Leave the work unstaged for the controller**

The controller commits `public/project-zoom-live.js public/project-zoom.css public/shell.js public/index.html public/all-projects.js test/project-zoom-live.test.mjs test/all-projects-ui.test.mjs test/shell.test.mjs package.json` (only those that changed) with the subject
`Open a project from its card and read it level by level without switching, down to the raw line of a step`.

---

### Task 7: The phone reads one project and an agent's steps, in phone form

**Files:**
- Modify: `phone-projects.mjs` (add `PHONE_ZOOM`, `phoneProject`, `phoneSteps`)
- Modify: `phone-actions.mjs` (the `project` and `steps` actions, the `zoom` dep)
- Modify: `phone-server.mjs` (two GET routes, their query mapping, the header comment)
- Modify: `phone-wiring.mjs` (`zoom` passed through), `server.mjs` (the `startPhone(` line)
- Test: `test/phone-zoom.test.mjs` (new); `test/phone-actions.test.mjs` and `test/phone-server.test.mjs` (pinned lists, one new test)

**Interfaces:**
- Consumes: `phoneStep` from `lens-steps.mjs` (Task 2); `PROJECT_ID` from `project-store.mjs`; the three reads of `makeLensZoomRoute` (Task 4), each answering `null` for a project that is not in the list:
  - `flows(projectId) -> { project, open: row[], done: row[], left, invalid }`
  - `agents(projectId) -> { project, agents: [{ sessionId, name, status, startedAt, waiting, latest: { text, at } | null }] }`
  - `steps(projectId, sessionId, { since, make }) -> { project, found, session: { sessionId, name, ended }, unread, steps, earliest, more, first, cursor, cutOff }` (`found: false` carries only `project`)
  - `project` is `{ id, name, watched, missing }`. A flow row is `{ id, title, status, agent, solo, createdAt, updatedAt, asks, steps: { done, total }, pr }`.
- Produces, from `phone-projects.mjs`:
  - `PHONE_ZOOM = { agents: 20, flows: 20, title: 80, steps: 200, text: 1000 }`
  - `phoneProject(flowsAnswer, agentsAnswer) -> null | { project: { id, name, watched, missing }, agents: [{ sessionId, name, status: 'busy' | 'idle', waiting, latest: { text, at } | null }], flows: [{ id, title, status: 'open' | 'blocked', agent, solo, asks, steps: { done, total } }], done, more: { agents, flows } }`
  - `phoneSteps(answer) -> { project, session: { sessionId, name, ended }, unread, steps, cursor, cutOff, more }` where a step is `{ seq, upd, t, kind: 'action', label, failed, running }` or `{ seq, upd, t, kind: 'said' | 'asked', text }` or `{ seq, upd, t, kind: 'message', from, text }`. NEVER a `result`.
- Produces, from `phone-actions.mjs`: `makePhoneActions({ …, zoom = null })`; actions `project({ id })` and `steps({ project, session, since })`, each `{ status, body }`.
- Produces, on the phone listener: `GET /phone/api/project?id=` and `GET /phone/api/steps?project=&session=&since=`. There is NO route for a raw line.

- [ ] **Step 1: Write the failing test**

Create `test/phone-zoom.test.mjs`:

```js
// Tests for the phone's look inside one project: its agents and open flows, and an agent's steps in PHONE FORM
// (phone-projects.mjs phoneProject and phoneSteps, the `project` and `steps` actions of phone-actions.mjs; spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 6). READ ONLY. An action is its label, never its
// result, and there is no read of a raw line at all.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-zoom-test-'))
process.env.FACTORY_DATA_DIR = ROOT
const { PHONE_ZOOM, phoneProject, phoneSteps } = await import('../phone-projects.mjs')
const { ACTIONS, makePhoneActions } = await import('../phone-actions.mjs')
const { phoneStep, stepOf } = await import('../lens-steps.mjs')
const P = await import('../phone-server.mjs')
after(() => fs.rmSync(ROOT, { recursive: true, force: true }))

const ABOUT = { id: 'flinki-v2', name: 'Flinki v2', watched: true, missing: false }
const row = (id, extra = {}) => ({
  id, title: `Flow ${id}`, status: 'open', agent: 'Agent 2', solo: false, createdAt: '2026-12-22T01:00:00.000Z', updatedAt: '2026-12-23T01:00:00.000Z',
  asks: 1, steps: { done: 1, total: 3 }, pr: { url: 'https://github.com/x/y/pull/7', number: 7, state: 'open' }, ...extra,
})
const agent = (n, extra = {}) => ({ sessionId: `s${n}`, name: `Agent ${n}`, status: 'busy', startedAt: 1_000, waiting: false, latest: { text: 'Ran: npm test', at: 2_000 }, ...extra })
const FLOWS = { project: ABOUT, open: [row('a'), row('b', { status: 'blocked', solo: true })], done: [row('c', { status: 'done' })], left: 0, invalid: 0 }
const AGENTS = { project: ABOUT, agents: [agent(1), agent(2, { status: 'idle', waiting: true, latest: null })] }
const STEPS = {
  project: ABOUT, found: true, session: { sessionId: 's1', name: 'Agent 1', ended: false }, unread: false, earliest: 1, more: true, first: 1, cursor: 9, cutOff: true,
  steps: [
    { seq: 1, upd: 4, t: '2026-12-23T06:00:00.000Z', kind: 'action', label: 'Ran: npm test', failed: true, running: false, result: 'SECRET=hunter2' },
    { seq: 2, upd: 2, t: '2026-12-23T06:01:00.000Z', kind: 'said', text: 'All green.\nNext: the page.', extra: 'x' },
    { seq: 3, upd: 3, t: null, kind: 'asked', text: 'Go on' },
    { seq: 5, upd: 5, t: null, kind: 'message', from: 'Master', text: 'Status?' },
    { seq: 6, upd: 6, t: null, kind: 'raw', text: '{"type":"assistant"}' },
    { seq: 0, kind: 'said', text: 'no number' },
    'text',
  ],
}

// ═══ the pure shapes ═══

test('the limits of the look inside are small and fixed', () => {
  assert.deepEqual({ ...PHONE_ZOOM }, { agents: 20, flows: 20, title: 80, steps: 200, text: 1000 })
})

test('one project: its agents and its open flows, trimmed to what the phone shows', () => {
  assert.deepEqual(phoneProject(FLOWS, AGENTS), {
    project: ABOUT,
    agents: [
      { sessionId: 's1', name: 'Agent 1', status: 'busy', waiting: false, latest: { text: 'Ran: npm test', at: 2_000 } },
      { sessionId: 's2', name: 'Agent 2', status: 'idle', waiting: true, latest: null },
    ],
    flows: [
      { id: 'a', title: 'Flow a', status: 'open', agent: 'Agent 2', solo: false, asks: 1, steps: { done: 1, total: 3 } },
      { id: 'b', title: 'Flow b', status: 'blocked', agent: 'Agent 2', solo: true, asks: 1, steps: { done: 1, total: 3 } },
    ],
    done: 1,
    more: { agents: 0, flows: 0 },
  })
})

test('long lists and long texts are cut, and what was left out is counted', () => {
  const many = { project: ABOUT, open: Array.from({ length: 25 }, (_, i) => row(`f${i}`, { title: 'x'.repeat(300) })), done: [], left: 4, invalid: 0 }
  const crowd = { project: ABOUT, agents: Array.from({ length: 23 }, (_, i) => agent(i, { latest: { text: 'y'.repeat(300), at: 1 } })) }
  const got = phoneProject(many, crowd)
  assert.equal(got.flows.length, 20)
  assert.equal(got.agents.length, 20)
  assert.deepEqual(got.more, { agents: 3, flows: 9 }) // 5 open ones past the 20, and the 4 the PC itself left out
  assert.equal(got.flows[0].title.length, 80)
  assert.equal(got.agents[0].latest.text.length, 80)
})

test('a project that is not in the list is null, and half an answer is still a safe shape', () => {
  assert.equal(phoneProject(null, null), null)
  assert.equal(phoneProject('x', []), null)
  assert.deepEqual(phoneProject({ project: ABOUT }, null), { project: ABOUT, agents: [], flows: [], done: 0, more: { agents: 0, flows: 0 } })
  assert.deepEqual(phoneProject(null, { project: { id: 'p', name: 7 }, agents: 'no' }).project, { id: 'p', name: '7', watched: false, missing: false })
})

test('steps in phone form are picked field by field, so a result text can never ride along', () => {
  const got = phoneSteps(STEPS)
  assert.deepEqual(got, {
    project: ABOUT,
    session: { sessionId: 's1', name: 'Agent 1', ended: false },
    unread: false,
    steps: [
      { seq: 1, upd: 4, t: '2026-12-23T06:00:00.000Z', kind: 'action', label: 'Ran: npm test', failed: true, running: false },
      { seq: 2, upd: 2, t: '2026-12-23T06:01:00.000Z', kind: 'said', text: 'All green.\nNext: the page.' },
      { seq: 3, upd: 3, t: null, kind: 'asked', text: 'Go on' },
      { seq: 5, upd: 5, t: null, kind: 'message', from: 'Master', text: 'Status?' },
    ],
    cursor: 9,
    cutOff: true,
    more: true,
  })
  assert.ok(!JSON.stringify(got).includes('hunter2'))
})

test('a label is cut to 80 characters, a text to 1000, and only the newest 200 steps are sent', () => {
  const long = { ...STEPS, steps: Array.from({ length: 230 }, (_, i) => ({ seq: i + 1, upd: i + 1, t: null, kind: i % 2 ? 'action' : 'said', label: 'L'.repeat(300), text: 'T'.repeat(3000) })) }
  const got = phoneSteps(long)
  assert.equal(got.steps.length, 200)
  assert.equal(got.steps[0].seq, 31)
  assert.equal(got.steps.find(s => s.kind === 'action').label.length, 80)
  assert.equal(got.steps.find(s => s.kind === 'said').text.length, 1000)
  assert.deepEqual(phoneSteps(null), { project: null, session: { sessionId: '', name: '', ended: false }, unread: false, steps: [], cursor: 0, cutOff: false, more: false })
})

// ═══ the two actions ═══

const talk = { send: async () => ({ status: 202, body: {} }), threadWithReplies: async () => ({}) }
function zoomOf(over = {}) {
  const seen = []
  const zoom = {
    flows: async id => (seen.push(['flows', id]), id === 'flinki-v2' ? FLOWS : null),
    agents: async id => (seen.push(['agents', id]), id === 'flinki-v2' ? AGENTS : null),
    steps: async (id, session, opts) => (seen.push(['steps', id, session, opts]), id !== 'flinki-v2' ? null : session === 's1' ? STEPS : { project: ABOUT, found: false }),
    ...over,
  }
  return { seen, actions: makePhoneActions({ relay: {}, talk, getStatus: async () => ({ agents: [] }), zoom }) }
}

test('the two reads are on the allowlist, and a raw line is on no list', () => {
  assert.ok(ACTIONS.includes('project') && ACTIONS.includes('steps'))
  assert.ok(!ACTIONS.some(a => /raw/i.test(a)))
  assert.ok(!Object.keys(P.API).some(k => /raw/i.test(k)))
  assert.equal(P.API['GET /phone/api/project'], 'project')
  assert.equal(P.API['GET /phone/api/steps'], 'steps')
})

test('project: an id that is not a project id never reaches the lens', async () => {
  const { seen, actions } = zoomOf()
  for (const id of [undefined, null, 7, '', '../x', 'A', 'a b', 'x'.repeat(41)]) assert.equal((await actions.project({ id })).status, 400, String(id))
  assert.equal((await actions.project('text')).status, 400)
  assert.deepEqual(seen, [])
})

test('project: the trimmed view, a 404 for one that is gone, and nothing at all without the lens', async () => {
  const { seen, actions } = zoomOf()
  const r = await actions.project({ id: 'flinki-v2' })
  assert.equal(r.status, 200)
  assert.deepEqual(r.body, phoneProject(FLOWS, AGENTS))
  assert.deepEqual(seen, [['flows', 'flinki-v2'], ['agents', 'flinki-v2']])
  assert.deepEqual(await actions.project({ id: 'gone' }), { status: 404, body: { error: 'That project is no longer on the PC.' } })
  assert.deepEqual(seen.slice(2), [['flows', 'gone']]) // a project that is gone is not asked for a second time
  const bare = makePhoneActions({ relay: {}, talk, getStatus: async () => ({ agents: [] }) })
  assert.equal((await bare.project({ id: 'flinki-v2' })).status, 404)
  assert.equal((await bare.steps({ project: 'flinki-v2', session: 's1' })).status, 404)
  const broken = zoomOf({ flows: async () => { throw new Error('disk') } }).actions
  assert.deepEqual(await broken.project({ id: 'flinki-v2' }), { status: 500, body: { error: 'That project could not be read.' } })
})

test('steps: the ids are checked first, and the cursor is a whole number or nothing', async () => {
  const { seen, actions } = zoomOf()
  assert.equal((await actions.steps({ project: '../x', session: 's1' })).status, 400)
  for (const session of [undefined, '', 'a/b', 'a b', 'x'.repeat(101)]) assert.equal((await actions.steps({ project: 'flinki-v2', session })).status, 400, String(session))
  assert.equal((await actions.steps(null)).status, 400)
  assert.deepEqual(seen, [])
  for (const [since, want] of [['12', 12], [undefined, 0], [null, 0], ['abc', 0], ['-3', 0], ['1e9', 0], [7, 0]]) {
    await actions.steps({ project: 'flinki-v2', session: 's1', since })
    assert.equal(seen.at(-1)[3].since, want, String(since))
  }
})

test('steps: built with the PHONE step maker, then trimmed; an agent or a project that is gone is a 404', async () => {
  const { seen, actions } = zoomOf()
  const r = await actions.steps({ project: 'flinki-v2', session: 's1', since: '3' })
  assert.equal(r.status, 200)
  assert.deepEqual(r.body, phoneSteps(STEPS))
  assert.equal(seen[0][3].make, phoneStep) // ⚠️ never stepOf: that one carries the result text
  assert.notEqual(seen[0][3].make, stepOf)
  assert.ok(!('before' in seen[0][3])) // the phone has no Load earlier
  assert.deepEqual(await actions.steps({ project: 'flinki-v2', session: 'other' }), { status: 404, body: { error: 'That agent is not in this project any more.' } })
  assert.deepEqual(await actions.steps({ project: 'gone', session: 's1' }), { status: 404, body: { error: 'That project is no longer on the PC.' } })
  const broken = zoomOf({ steps: async () => { throw new Error('disk') } }).actions
  assert.deepEqual(await broken.steps({ project: 'flinki-v2', session: 's1' }), { status: 500, body: { error: 'Those steps could not be read.' } })
})

test('end to end: a feed event with a result reaches the phone as a label and nothing more', async () => {
  const event = { seq: 1, upd: 2, t: '2026-12-23T06:00:00.000Z', kind: 'tool', tool: 'Bash', command: 'cat .env', result: 'API_KEY=sk-live-123', isError: false, doneAt: '2026-12-23T06:00:01.000Z' }
  const steps = async (id, session, { make }) => ({ project: ABOUT, found: true, session: { sessionId: session, name: 'Agent 1', ended: false }, unread: false, steps: [make(event)], earliest: 1, more: false, first: 1, cursor: 2, cutOff: false })
  const r = await zoomOf({ steps }).actions.steps({ project: 'flinki-v2', session: 's1' })
  assert.equal(r.status, 200)
  assert.equal(r.body.steps.length, 1)
  assert.deepEqual(Object.keys(r.body.steps[0]).sort(), ['failed', 'kind', 'label', 'running', 'seq', 't', 'upd'])
  assert.match(r.body.steps[0].label, /^Ran: cat \.env/)
  assert.ok(!JSON.stringify(r.body).includes('sk-live-123'))
})

// ═══ the wiring ═══

test('the wiring hands the phone three reads by name and never the raw one', () => {
  const server = fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8')
  const line = server.split('\n').find(l => l.startsWith('startPhone('))
  assert.ok(line, 'server.mjs starts the phone on one line')
  assert.ok(line.includes('zoom: { flows: lensZoomRoute.flows, agents: lensZoomRoute.agents, steps: lensZoomRoute.steps }'))
  assert.ok(!line.includes('lensZoomRoute.raw') && !/zoom: lensZoomRoute\b/.test(line), 'never the whole route object: it holds raw')
  const wiring = fs.readFileSync(new URL('../phone-wiring.mjs', import.meta.url), 'utf8')
  assert.match(wiring, /makePhoneActions\(\{ relay, talk, getStatus, alerts, prs, projects, zoom, prReader \}\)/)
  const code = fs.readFileSync(new URL('../phone-actions.mjs', import.meta.url), 'utf8').split('\n').filter(l => !l.trim().startsWith('//')).join('\n')
  assert.ok(!/\.raw\b|rawLine/.test(code), 'the actions call no raw read')
})
```

- [ ] **Step 2: Change the pinned lists, and add the listener test**

(a) In `test/phone-actions.test.mjs`, the allowlist test (about line 42) becomes:

```js
test('the allowlist is exactly: read the summary, the orchestration, the projects, one project, an agent steps, a flow sheet and a pull request, answer, tick, complete, and talk to the coordinator', () => {
  assert.deepEqual([...ACTIONS].sort(), ['answer', 'complete', 'flow', 'orchestration', 'pr', 'project', 'projects', 'steps', 'summary', 'talk', 'talkSend', 'tick'])
  assert.deepEqual(Object.keys(actions()).sort(), [...ACTIONS].sort())
})
```

(b) In `test/phone-server.test.mjs`:

- In the `const actions = { … }` line near the top, add `project: recorder('project'), steps: recorder('steps')` after `pr: recorder('pr')`.
- The API table test (about line 386) becomes:

```js
test('the API table is exactly the twelve actions (the pull request read and the look inside a project among them) and the one setting', () => {
  assert.deepEqual(Object.keys(P.API).sort(), ['GET /phone/api/flow', 'GET /phone/api/orchestration', 'GET /phone/api/pr', 'GET /phone/api/project', 'GET /phone/api/projects', 'GET /phone/api/steps', 'GET /phone/api/summary', 'GET /phone/api/talk', 'POST /phone/api/answer', 'POST /phone/api/complete', 'POST /phone/api/prefs', 'POST /phone/api/talk', 'POST /phone/api/tick'])
})
```

- Directly below that test, add:

```js
test('one project and an agent steps are GET only, behind the session, and pass on only their own keys; no raw line is served', async () => {
  for (const p of ['/phone/api/project?id=flinki-v2', '/phone/api/steps?project=flinki-v2&session=s1']) {
    const r = await request('GET', p)
    assert.equal(r.status, 401, `${p} without a session`)
    assert.equal(r.headers['cache-control'], 'no-store')
  }
  const user = await signIn()
  for (const p of ['/phone/api/project', '/phone/api/steps']) assert.equal((await write(p, { id: 'x' }, asUser(user))).status, 404, `POST ${p}`)
  // ⚠️ the raw line behind a step is read on the PC only: the phone listener has no such address, in any spelling
  for (const p of ['/phone/api/raw', '/phone/api/raw?project=flinki-v2&session=s1&seq=1', '/phone/api/lens/flinki-v2/raw', '/api/lens/flinki-v2/raw?session=s1&seq=1', '/api/lens/flinki-v2/steps?session=s1', '/api/lens/flinki-v2/flows']) {
    assert.equal((await request('GET', p, { headers: asUser(user) })).status, 404, `GET ${p}`)
  }
  assert.deepEqual(calls, [])
  await request('GET', '/phone/api/project?id=flinki-v2&id=other&path=x', { headers: { cookie: user.cookie } })
  await request('GET', '/phone/api/steps?project=flinki-v2&session=s1&since=12&before=3&seq=4&project=other', { headers: { cookie: user.cookie } })
  await request('GET', '/phone/api/steps', { headers: { cookie: user.cookie } })
  assert.deepEqual(calls, [['project', { id: 'flinki-v2' }], ['steps', { project: 'flinki-v2', session: 's1', since: '12' }], ['steps', { project: null, session: null, since: null }]], 'the first value of each key, as given: the action checks it')
})
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `node --test test/phone-zoom.test.mjs test/phone-actions.test.mjs test/phone-server.test.mjs`
Expected: FAIL. `test/phone-zoom.test.mjs` fails at its import (`phone-projects.mjs` has no `PHONE_ZOOM`); the two changed tests fail on the lists.

- [ ] **Step 4: Add the two pure shapes to `phone-projects.mjs`**

(a) In the header comment, below the `phoneProjects(answer) -> …` line, add:

```js
//   phoneProject(flowsAnswer, agentsAnswer) -> null | { project, agents, flows, done, more: { agents, flows } }
//     the look inside ONE project (lens-zoom-routes.mjs flows and agents): its agents and its OPEN flows
//   phoneSteps(answer) -> { project, session, unread, steps, cursor, cutOff, more }
//     an agent's steps (lens-zoom-routes.mjs steps, built with lens-steps.mjs phoneStep)
```

and below the `⚠️ WHAT NEVER GOES TO THE PHONE` list, add:

```js
// ⚠️ A STEP IS PICKED AGAIN HERE, FIELD BY FIELD (phoneSteps): the server already builds it in phone form, but this
// second pick is what makes sure. If a step with a `result` were ever handed in, the result would still not be sent.
```

(b) At the end of the file, add:

```js
// ═══ the look inside one project ═══

export const PHONE_ZOOM = Object.freeze({ agents: 20, flows: 20, title: 80, steps: 200, text: 1000 })

const finite = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const seqOf = v => (Number.isSafeInteger(v) && v > 0 ? v : 0)
/** A text cut to `max` characters with its line breaks kept (an agent's words are drawn as written). */
const clip = (s, max) => {
  const t = String(s ?? '')
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`
}
const aboutOf = p => (isObj(p) ? { id: String(p.id ?? ''), name: cut(p.name, PHONE_LIMITS.name), watched: p.watched === true, missing: p.missing === true } : null)

function agentOf(a) {
  const latest = isObj(a.latest) ? a.latest : null
  return {
    sessionId: String(a.sessionId ?? ''),
    name: cut(a.name, PHONE_LIMITS.name),
    status: a.status === 'busy' ? 'busy' : 'idle',
    waiting: a.waiting === true,
    latest: latest ? { text: cut(latest.text, PHONE_LIMITS.latest), at: finite(latest.at) } : null,
  }
}

function flowOf(f) {
  const steps = isObj(f.steps) ? f.steps : {}
  return {
    id: String(f.id ?? ''),
    title: cut(f.title, PHONE_ZOOM.title),
    status: f.status === 'blocked' ? 'blocked' : 'open',
    agent: cut(f.agent, PHONE_LIMITS.name),
    solo: f.solo === true,
    asks: count(f.asks),
    steps: { done: count(steps.done), total: count(steps.total) },
  }
}

/** One project for the phone; null when neither answer names a project (it is not in the list). */
export function phoneProject(flowsAnswer, agentsAnswer) {
  const f = isObj(flowsAnswer) ? flowsAnswer : null
  const a = isObj(agentsAnswer) ? agentsAnswer : null
  const project = aboutOf(f?.project) || aboutOf(a?.project)
  if (!project) return null
  const agents = list(a?.agents)
  const open = list(f?.open)
  return {
    project,
    agents: agents.slice(0, PHONE_ZOOM.agents).map(agentOf),
    flows: open.slice(0, PHONE_ZOOM.flows).map(flowOf),
    done: list(f?.done).length, // finished in the last 7 days, as far as the PC listed them: a count, never their content
    more: { agents: Math.max(0, agents.length - PHONE_ZOOM.agents), flows: Math.max(0, open.length - PHONE_ZOOM.flows) + count(f?.left) },
  }
}

/** ONE step, picked by name. An action keeps its label and two marks; a kind this file does not know is dropped. */
function stepForPhone(s) {
  const seq = seqOf(s.seq)
  if (!seq) return null
  const head = { seq, upd: seqOf(s.upd) || seq, t: timeText(s.t) }
  if (s.kind === 'action') return { ...head, kind: 'action', label: cut(s.label, PHONE_LIMITS.latest), failed: s.failed === true, running: s.running === true }
  if (s.kind === 'said' || s.kind === 'asked') return { ...head, kind: s.kind, text: clip(s.text, PHONE_ZOOM.text) }
  if (s.kind === 'message') return { ...head, kind: 'message', from: cut(s.from, PHONE_LIMITS.name), text: clip(s.text, PHONE_ZOOM.text) }
  return null
}

export function phoneSteps(answer) {
  const a = isObj(answer) ? answer : {}
  const s = isObj(a.session) ? a.session : {}
  return {
    project: aboutOf(a.project),
    session: { sessionId: String(s.sessionId ?? ''), name: cut(s.name, PHONE_LIMITS.name), ended: s.ended === true },
    unread: a.unread === true,
    steps: list(a.steps).slice(-PHONE_ZOOM.steps).map(stepForPhone).filter(Boolean),
    cursor: count(a.cursor),
    cutOff: a.cutOff === true,
    more: a.more === true,
  }
}
```

- [ ] **Step 5: Add the two actions to `phone-actions.mjs`**

(a) In the header comment, below the `projects  read: …` line, add:

```js
//   project, steps   read: ONE project (its agents and open flows) and one agent's steps in PHONE FORM: the agent's
//             words, and each action as a short label. Read through the lens (lens-zoom-routes.mjs), which cannot
//             write. ⚠️ Never a result, never a raw line: the steps are built with lens-steps.mjs phoneStep and
//             picked again in phone-projects.mjs, and `zoom` is handed three reads by name, never the raw one.
```

and in the `NOT here, on purpose:` sentence, add `the raw line behind a step, a result, Switch to a project, ` right after `NOT here, on purpose: `.

(b) Change the imports: add

```js
import { phoneStep } from './lens-steps.mjs'
```

above the `pipeline.mjs` import, change the `phone-projects.mjs` import to

```js
import { phoneProject, phoneProjects, phoneSteps } from './phone-projects.mjs'
```

and add below it

```js
import { PROJECT_ID } from './project-store.mjs'
```

(c) Change `ACTIONS` and add three constants below `const NODE`:

```js
export const ACTIONS = Object.freeze(['summary', 'orchestration', 'projects', 'project', 'steps', 'flow', 'pr', 'answer', 'tick', 'complete', 'talk', 'talkSend'])
```

```js
const SESSION = /^[A-Za-z0-9_-]{1,100}$/
const GONE_PROJECT = 'That project is no longer on the PC.'
const GONE_AGENT = 'That agent is not in this project any more.'
```

(d) In the `makePhoneActions({ … })` parameter list, add `zoom = null,` right after `projects = () => null,`.

(e) Directly above the final `return { summary, … }`, add:

```js
  // ONE project, then one agent's steps (phone-projects.mjs phoneProject, phoneSteps). The ids are checked HERE
  // before the lens is asked, and the lens checks them again. With no `zoom` (a test, or a server built without
  // it) every project is gone.
  async function projectGet(b) {
    const id = isObject(b) ? b.id : null
    if (typeof id !== 'string' || !PROJECT_ID.test(id)) return no(400, 'That is not a project id.')
    if (!zoom) return no(404, GONE_PROJECT)
    try {
      const flows = await zoom.flows(id)
      if (!flows) return no(404, GONE_PROJECT)
      const view = phoneProject(flows, await zoom.agents(id))
      return view ? ok(view) : no(404, GONE_PROJECT)
    } catch {
      return no(500, 'That project could not be read.')
    }
  }

  async function stepsGet(b) {
    const o = isObject(b) ? b : {}
    if (typeof o.project !== 'string' || !PROJECT_ID.test(o.project)) return no(400, 'That is not a project id.')
    if (typeof o.session !== 'string' || !SESSION.test(o.session)) return no(400, 'That is not an agent.')
    // the cursor of the last read, as the address gave it: digits, or the newest page
    const since = typeof o.since === 'string' && /^\d{1,15}$/.test(o.since) ? Number(o.since) : 0
    if (!zoom) return no(404, GONE_PROJECT)
    try {
      // ⚠️ make: phoneStep. The steps are BUILT in phone form (a label, never a result). No `before`: no Load earlier.
      const got = await zoom.steps(o.project, o.session, { since, make: phoneStep })
      if (!got) return no(404, GONE_PROJECT)
      if (!got.found) return no(404, GONE_AGENT)
      return ok(phoneSteps(got))
    } catch {
      return no(500, 'Those steps could not be read.')
    }
  }
```

(f) Change the final `return` to:

```js
  return { summary, orchestration: () => orch.orchestration(), projects: projectsGet, project: projectGet, steps: stepsGet, flow: b => orch.flow(b), pr: b => prReader.read(b), answer, tick, complete, talk: talkGet, talkSend }
```

- [ ] **Step 6: Add the two routes to `phone-server.mjs`**

(a) In the header comment, below the `GET  /phone/api/projects` line, add (keep the column of `|` aligned with its neighbours):

```js
//   GET  /phone/api/project?id=    |  (read only: one project's agents and open flows; only the first id is passed on)
//   GET  /phone/api/steps?project=&session=&since=  (read only: one agent's steps in phone form; the first value of
//                                  |  each of those three keys and nothing else. There is NO address for a raw line)
```

(b) In `API`, below the `'GET /phone/api/projects': 'projects',` line, add:

```js
  'GET /phone/api/project': 'project',
  'GET /phone/api/steps': 'steps',
```

(c) In the handler, the `const body = …` expression gains two lines after the `action === 'pr'` line:

```js
        : action === 'project' ? { id: q.get('id') }
        : action === 'steps' ? { project: q.get('project'), session: q.get('session'), since: q.get('since') }
```

and the comment above it gains one sentence at its end: `A project's id and an agent's steps likewise: the named keys, first value, as given.`

- [ ] **Step 7: Pass `zoom` through `phone-wiring.mjs` and `server.mjs`**

(a) `phone-wiring.mjs`: in the header comment's `startPhone({ … })` line add `zoom?` after `prs?`, and below the `prs:` lines add:

```js
//   zoom:   three reads of ONE project through the lens (lens-zoom-routes.mjs flows, agents, steps), for the phone's
//           look inside a project. ⚠️ server.mjs names the three: the route's raw read is never handed over
```

In the `startPhone({ … })` parameter list add `zoom = null,` right after `projects = () => null,`, and change the actions line to:

```js
  const actions = makePhoneActions({ relay, talk, getStatus, alerts, prs, projects, zoom, prReader })
```

(b) `server.mjs`: the `startPhone(` line becomes (ONE line):

```js
startPhone({ getStatus, relay, run: claudeRun, sessions: liveSessions, transcriptFile, gh, alerts: () => predictRoute.alerts(), prs: () => prListRoute.list.snapshot().items, projects: () => allProjectsRoute.snapshot(), zoom: { flows: lensZoomRoute.flows, agents: lensZoomRoute.agents, steps: lensZoomRoute.steps } })
```

- [ ] **Step 8: Run the tests to verify they pass**

Run: `node --test test/phone-zoom.test.mjs test/phone-actions.test.mjs test/phone-server.test.mjs test/phone-projects.test.mjs test/lens-zoom-routes.test.mjs`
Expected: PASS, 0 fail.

Then `node tools/check.mjs`. Expected: `378 files checked.` (no new file in this task).

- [ ] **Step 9: Leave the work unstaged for the controller**

The controller commits `phone-projects.mjs phone-actions.mjs phone-server.mjs phone-wiring.mjs server.mjs test/phone-zoom.test.mjs test/phone-actions.test.mjs test/phone-server.test.mjs` with the subject
`Let the phone read one project and the steps of an agent, as labels and never results`.

---

### Task 8: The phone page: Look inside a project, then an agent's steps

**Files:**
- Create: `public/phone-zoom.js`
- Modify: `public/phone-projects.js` (the Look inside button, `stepWhen` shared), `public/phone-app.js` (state, poll, draw, click), `public/phone.html` (one script tag), `public/phone.css` (styles), `phone-server.mjs` (`ASSETS`)
- Test: `test/phone-zoom-ui.test.mjs` (new); `test/phone-projects-ui.test.mjs` (two tests change); `test/phone-server.test.mjs` (the assets list)
- Modify: `package.json` (`checkList`, `public/phone-zoom.js`, with the helper)

**Interfaces:**
- Consumes: `GET /phone/api/project?id=` and `GET /phone/api/steps?project=&session=&since=` with the answers of Task 7 (`phoneProject`, `phoneSteps`); errors as `{ error }` with 400, 404 or 500. `window.PhoneState.clock(iso)`; `window.PhoneProjects` (this task adds `stepWhen(ms, now)` to it). In `phone-app.js`: `st`, `call(method, url) -> { status, json }` (status 0 when the PC cannot be reached), `draw()`, `OFFLINE`.
- Produces `window.PhoneZoom`:
  - PURE: `view(zoom, projects, now)`, `projectView(zoom, card, now)`, `stepsView(zoom)`, `mergeSteps(old, incoming)`, `KEEP = 200`
  - LIVE: `make({ root, st, call, draw, offline }) -> { isOpen(), open(id), openAgent(sessionId), back(), load(), onClick(target) }`
  - State it keeps in `st.zoom`: `null | { id, name, loading, data, error, agent: null | { session, name, loading, steps, cursor, cutOff, more, unread, ended, error } }`
  - Hooks: `data-ph-project="<project id>"` (Look inside, on a card), `data-ph-agent="<session id>"` (See the steps), `data-ph-zoom-back`, the heading `#phZoomTitle`.

- [ ] **Step 1: Write the failing test**

Create `test/phone-zoom-ui.test.mjs`:

```js
// Tests for the phone's look inside one project and at an agent's steps (public/phone-zoom.js), and its place in
// the Projects tab (spec docs/superpowers/specs/2026-12-23-all-projects-design.md, sections 4 and 6). Browser scripts in
// a vm with a bare window. ⚠️ An object made inside the vm has another prototype, so state is compared as a plain copy.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = f => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8')
const ctx = vm.createContext({ window: {} })
for (const f of ['phone-state.js', 'phone-projects.js', 'phone-zoom.js']) vm.runInContext(read(f), ctx)
const Z = ctx.window.PhoneZoom
const plain = v => JSON.parse(JSON.stringify(v))

const NOW = new Date(2026, 11, 23, 14, 5).getTime()
const at = (h, m) => new Date(2026, 11, 23, h, m).toISOString()
const PROJECT = {
  project: { id: 'flinki-v2', name: 'Flinki <v2>', watched: true, missing: false },
  agents: [
    { sessionId: 's1', name: 'Agent <1>', status: 'busy', waiting: true, latest: { text: 'Ran: npm <test>', at: NOW - 240_000 } },
    { sessionId: 'bad id"', name: 'Agent 2', status: 'idle', waiting: false, latest: null },
  ],
  flows: [
    { id: 'a', title: 'Login <page>', status: 'blocked', agent: 'Agent <1>', solo: true, asks: 1, steps: { done: 1, total: 3 } },
    { id: 'b', title: 'Plain', status: 'open', agent: '', solo: false, asks: 0, steps: { done: 1, total: 1 } },
  ],
  done: 4,
  more: { agents: 0, flows: 2 },
}
const zoom = (extra = {}) => ({ id: 'flinki-v2', name: 'Flinki <v2>', loading: false, data: PROJECT, error: '', agent: null, ...extra })
const CARDS = { projects: [{ id: 'flinki-v2', state: 'waiting', waiting: 2 }] }
const STEPS = [
  { seq: 1, upd: 1, t: at(13, 58), kind: 'asked', text: 'Fix the <login>' },
  { seq: 2, upd: 4, t: at(13, 59), kind: 'action', label: 'Ran: npm <test>', failed: true, running: false, result: 'SECRET' },
  { seq: 3, upd: 3, t: at(14, 1), kind: 'said', text: 'One test fails.\nLooking.' },
  { seq: 5, upd: 5, t: null, kind: 'message', from: 'Master <m>', text: 'Status?' },
  { seq: 6, upd: 6, t: at(14, 4), kind: 'action', label: 'Read: server.mjs', failed: false, running: true },
]
const agentZoom = (extra = {}) => zoom({ agent: { session: 's1', name: 'Agent <1>', loading: false, steps: STEPS, cursor: 6, cutOff: false, more: false, unread: false, ended: false, error: '', ...extra } })

// ═══ the pure markup ═══

test('one project: the way back, its name, its state from the card, its agents and its open flows, all escaped', () => {
  const h = Z.view(zoom(), CARDS, NOW)
  assert.match(h, /<button type="button" class="link ph-zoom-back" data-ph-zoom-back>Back to all projects<\/button>/)
  assert.match(h, /<h2 class="ph-zoom-title" id="phZoomTitle" tabindex="-1">Flinki &lt;v2&gt;<\/h2>/)
  assert.match(h, /class="ph-proj-state ph-proj-waiting">Waiting on you: 2</)
  assert.match(h, /<h3 class="ph-h">Agents<\/h3>/)
  assert.match(h, /Agent &lt;1&gt;<\/span><span class="ph-proj-tag">working</)
  assert.match(h, /<p class="ph-proj-state ph-proj-waiting">Waiting on you<\/p>/)
  assert.match(h, /Ran: npm &lt;test&gt; · 14:01/)
  assert.match(h, /<h3 class="ph-h">Open flows<\/h3>/)
  assert.match(h, /Login &lt;page&gt;/)
  assert.match(h, /Agent &lt;1&gt; · 1 of 3 steps · 1 question open · blocked · solo/)
  assert.match(h, /<p class="ph-sub">1 of 1 step<\/p>/)
  assert.match(h, /2 more flows on the PC\./)
  assert.match(h, /4 finished in the last 7 days\./)
  assert.ok(!h.includes('<v2>') && !h.includes('<1>') && !h.includes('<test>') && !h.includes('<page>'))
})

test('See the steps is drawn only for an agent whose id is a plain session id', () => {
  const h = Z.view(zoom(), CARDS, NOW)
  assert.deepEqual([...h.matchAll(/data-ph-agent="([^"]*)"/g)].map(m => m[1]), ['s1'])
  assert.match(h, /<button type="button" class="ph-btn" data-ph-agent="s1">See the steps<\/button>/)
  assert.ok(!/<a |<form|<input/.test(h), 'nothing to change, nowhere to go')
})

test('one project: reading, a failure, nothing online, no open flow, a missing folder', () => {
  const reading = Z.view(zoom({ data: null, loading: true }), CARDS, NOW)
  assert.match(reading, /<p class="ph-line" role="status">Reading the project…<\/p>/)
  assert.match(reading, /Back to all projects/)
  const failed = Z.view(zoom({ data: null, error: 'That project is no longer on the PC.' }), null, NOW)
  assert.match(failed, /<p class="ph-sub ph-proj-problem" role="status">That project is no longer on the PC\.<\/p>/)
  assert.ok(!failed.includes('Reading the project'))
  assert.ok(!failed.includes('ph-proj-state'), 'no card held: no state line')
  const empty = Z.view(zoom({ data: { ...PROJECT, project: { ...PROJECT.project, missing: true }, agents: [], flows: [], done: 0, more: { agents: 2, flows: 0 } } }), CARDS, NOW)
  assert.match(empty, /The data folder of this project is missing on the PC\./)
  assert.match(empty, /No agent is online in this project\./)
  assert.match(empty, /2 more agents on the PC\./)
  assert.match(empty, /No open flow\./)
  assert.match(empty, /0 finished in the last 7 days\./)
  // a failed refresh keeps what is on screen and says why
  const stale = Z.view(zoom({ error: 'Cannot reach your PC.' }), CARDS, NOW)
  assert.match(stale, /Cannot reach your PC\./)
  assert.match(stale, /See the steps/)
  assert.equal(Z.view(null, CARDS, NOW), '')
})

test('an agent steps: newest first, an action by its label and its mark, the words as written, never a result', () => {
  const h = Z.view(agentZoom(), CARDS, NOW)
  assert.match(h, /data-ph-zoom-back>Back to Flinki &lt;v2&gt;<\/button>/)
  assert.match(h, /<h2 class="ph-zoom-title" id="phZoomTitle" tabindex="-1">Agent &lt;1&gt;<\/h2>/)
  assert.match(h, /Newest first\. An action is shown by its name only: results stay on the PC\./)
  const order = [...h.matchAll(/<li class="ph-step ph-step-([a-z]+)/g)].map(m => m[1])
  assert.deepEqual(order, ['action', 'message', 'said', 'action', 'asked'])
  assert.match(h, /<li class="ph-step ph-step-action"><span class="ph-step-time">14:04<\/span><span class="ph-step-text">Read: server\.mjs<\/span><span class="ph-step-mark">running<\/span><\/li>/)
  assert.match(h, /<li class="ph-step ph-step-action is-failed"><span class="ph-step-time">13:59<\/span><span class="ph-step-text">Ran: npm &lt;test&gt;<\/span><span class="ph-step-mark">failed<\/span><\/li>/)
  assert.match(h, /<span class="ph-step-who">From Master &lt;m&gt;<\/span>Status\?/)
  assert.match(h, /<span class="ph-step-who">You<\/span>Fix the &lt;login&gt;/)
  assert.match(h, /<p class="ph-step-text">One test fails\.\nLooking\.<\/p>/)
  assert.ok(!h.includes('SECRET'), 'a field the view does not know is never drawn')
  assert.ok(!/<button(?![^>]*data-ph-zoom-back)|<a |<form|<input/.test(h), 'the only thing to press is Back')
})

test('an agent steps: reading, none yet, unreadable, ended, a failure, and earlier steps left on the PC', () => {
  assert.match(Z.view(agentZoom({ steps: [], loading: true }), CARDS, NOW), /<p class="ph-line" role="status">Reading the steps…<\/p>/)
  assert.match(Z.view(agentZoom({ steps: [] }), CARDS, NOW), /No step yet\./)
  assert.match(Z.view(agentZoom({ steps: [], unread: true }), CARDS, NOW), /The steps cannot be read right now\./)
  assert.match(Z.view(agentZoom({ ended: true }), CARDS, NOW), /This session has ended\./)
  const failed = Z.view(agentZoom({ steps: [], error: 'That agent is not in this project any more.' }), CARDS, NOW)
  assert.match(failed, /role="status">That agent is not in this project any more\.</)
  assert.ok(!failed.includes('No step yet'))
  assert.ok(!Z.view(agentZoom(), CARDS, NOW).includes('Earlier steps are on the PC.'))
  assert.match(Z.view(agentZoom({ cutOff: true }), CARDS, NOW), /Earlier steps are on the PC\./)
  assert.match(Z.view(agentZoom({ more: true }), CARDS, NOW), /Earlier steps are on the PC\./)
  assert.match(Z.view(agentZoom({ name: '' }), CARDS, NOW), /tabindex="-1">Agent<\/h2>/)
})

test('nothing from the data reaches an attribute raw', () => {
  const nasty = `x"><b a='1'>&y`
  const data = {
    project: { id: nasty, name: nasty, watched: true, missing: false },
    agents: [{ sessionId: nasty, name: nasty, status: nasty, waiting: true, latest: { text: nasty, at: NOW } }],
    flows: [{ id: nasty, title: nasty, status: nasty, agent: nasty, solo: true, asks: 2, steps: { done: 1, total: 2 } }],
    done: 0, more: {},
  }
  const steps = [{ seq: 1, upd: 1, t: nasty, kind: 'action', label: nasty, failed: true, running: true }, { seq: 2, upd: 2, t: nasty, kind: 'message', from: nasty, text: nasty }, { seq: 3, upd: 3, t: null, kind: nasty, text: nasty }]
  const pages = [
    Z.view(zoom({ id: nasty, name: nasty, data, error: nasty }), { projects: [{ id: nasty, state: nasty, waiting: 1 }] }, NOW),
    Z.view(zoom({ id: nasty, name: nasty, data, agent: { session: nasty, name: nasty, loading: false, steps, cursor: 3, cutOff: true, more: true, unread: false, ended: true, error: nasty } }), null, NOW),
  ]
  for (const h of pages) {
    assert.ok(!h.includes(nasty), 'the raw value is never drawn')
    assert.ok(h.includes('x&quot;&gt;&lt;b a=&#39;1&#39;&gt;&amp;y'), 'it is drawn escaped')
    for (const tag of h.match(/<[^>]+>/g)) assert.match(tag, /^<\/?[a-z0-9]+(\s+(class|role|type|id|tabindex|data-ph-zoom-back)(="[A-Za-z0-9 -]*")?)*>$/, tag)
  }
  assert.match(pages[1], /<li class="ph-step ph-step-said">/) // a kind that is not one of the four is drawn as plain words, never as a class from the data
})

test('steps are merged by their number: a changed one replaces the old, the order holds, the newest 200 are kept', () => {
  const got = Z.mergeSteps([{ seq: 1, text: 'a' }, { seq: 3, text: 'c' }], [{ seq: 3, text: 'c2' }, { seq: 2, text: 'b' }, { seq: 'x' }, null])
  assert.deepEqual(plain(got), [{ seq: 1, text: 'a' }, { seq: 2, text: 'b' }, { seq: 3, text: 'c2' }])
  assert.equal(Z.KEEP, 200)
  const many = Z.mergeSteps(Array.from({ length: 150 }, (_, i) => ({ seq: i + 1 })), Array.from({ length: 150 }, (_, i) => ({ seq: i + 151 })))
  assert.equal(many.length, 200)
  assert.equal(many[0].seq, 101)
  assert.equal(Z.mergeSteps(null, undefined).length, 0)
})

// ═══ the live half ═══

const ok = json => ({ status: 200, json })
function harness(answers = []) {
  const asked = []
  const focused = []
  let draws = 0
  const el = name => ({ focus: () => focused.push(name) })
  const root = {
    querySelector: sel => (sel === '#phZoomTitle' ? el('title') : null),
    querySelectorAll: sel => (sel === '[data-ph-project]' ? [{ getAttribute: () => 'flinki-v2', focus: () => focused.push('look') }] : sel === '[data-ph-agent]' ? [{ getAttribute: () => 's1', focus: () => focused.push('agent') }] : []),
  }
  const st = { zoom: null, projects: { projects: [{ id: 'flinki-v2', name: 'Flinki v2' }] } }
  const call = async (method, url) => {
    asked.push(`${method} ${url}`)
    const next = answers.shift()
    return typeof next === 'function' ? next() : next
  }
  const live = Z.make({ root, st, call, draw: () => { draws++ }, offline: 'Cannot reach your PC.' })
  return { asked, focused, st, live, answers, draws: () => draws }
}
const page = (cursor, steps, extra = {}) => ok({ project: PROJECT.project, session: { sessionId: 's1', name: 'Agent 1', ended: false }, unread: false, steps, cursor, cutOff: false, more: false, ...extra })

test('Look inside opens the project: its name from the card at once, then what the PC answers', async () => {
  const h = harness([ok(PROJECT)])
  assert.equal(h.live.isOpen(), false)
  const done = h.live.open('flinki-v2')
  assert.deepEqual(plain(h.st.zoom), { id: 'flinki-v2', name: 'Flinki v2', loading: true, data: null, error: '', agent: null })
  assert.equal(h.live.isOpen(), true)
  assert.deepEqual(h.focused, ['title'])
  await done
  assert.deepEqual(h.asked, ['GET /phone/api/project?id=flinki-v2'])
  assert.equal(h.st.zoom.loading, false)
  assert.equal(h.st.zoom.data.done, 4)
})

test('a failed read keeps what is on screen and says why; a session that ended says nothing here', async () => {
  const h = harness([ok(PROJECT), { status: 500, json: { error: 'That project could not be read.' } }, { status: 0, json: {} }, { status: 401, json: {} }, ok(PROJECT)])
  await h.live.open('flinki-v2')
  await h.live.load()
  assert.equal(h.st.zoom.error, 'That project could not be read.')
  assert.equal(h.st.zoom.data.done, 4)
  await h.live.load()
  assert.equal(h.st.zoom.error, 'Cannot reach your PC.')
  h.st.zoom.error = ''
  await h.live.load()
  assert.equal(h.st.zoom.error, '') // 401: phone-app.js goes back to the PIN by itself
  await h.live.load()
  assert.equal(h.st.zoom.error, '')
})

test('an answer that arrives after Back is dropped', async () => {
  let land
  const h = harness([() => new Promise(r => { land = r })])
  const done = h.live.open('flinki-v2')
  h.live.back()
  assert.equal(h.st.zoom, null)
  assert.deepEqual(h.focused, ['title', 'look']) // the focus goes back to the card's own button
  land(ok(PROJECT))
  await done
  assert.equal(h.st.zoom, null)
})

test('See the steps reads the newest page, then only what changed since, and merges it', async () => {
  const h = harness([ok(PROJECT), page(5, [{ seq: 4, upd: 4, kind: 'said', text: 'a' }, { seq: 5, upd: 5, kind: 'action', label: 'Ran: x', running: true }], { more: true }), page(7, [{ seq: 5, upd: 7, kind: 'action', label: 'Ran: x', running: false }, { seq: 6, upd: 6, kind: 'said', text: 'b' }], { more: true, session: { sessionId: 's1', name: 'Agent 1', ended: true } })])
  await h.live.open('flinki-v2')
  const first = h.live.openAgent('s1')
  assert.deepEqual(plain(h.st.zoom.agent), { session: 's1', name: 'Agent <1>', loading: true, steps: [], cursor: 0, cutOff: false, more: false, unread: false, ended: false, error: '' })
  await first
  assert.equal(h.asked[1], 'GET /phone/api/steps?project=flinki-v2&session=s1')
  assert.equal(h.st.zoom.agent.cursor, 5)
  assert.equal(h.st.zoom.agent.more, true)
  assert.equal(h.st.zoom.agent.name, 'Agent 1')
  await h.live.load()
  assert.equal(h.asked[2], 'GET /phone/api/steps?project=flinki-v2&session=s1&since=5')
  assert.deepEqual(plain(h.st.zoom.agent.steps.map(s => s.seq)), [4, 5, 6])
  assert.equal(h.st.zoom.agent.steps[1].running, false) // the changed step replaced the old one
  assert.equal(h.st.zoom.agent.cursor, 7)
  assert.equal(h.st.zoom.agent.ended, true)
  assert.equal(h.st.zoom.agent.more, true) // set by the first page only: a later page always has older steps before it
})

test('a cursor that went backwards means the PC started its numbers again: the page is read afresh, once', async () => {
  const h = harness([ok(PROJECT), page(9, [{ seq: 8, upd: 8, kind: 'said', text: 'old' }]), page(2, []), page(2, [{ seq: 1, upd: 1, kind: 'said', text: 'new' }])])
  await h.live.open('flinki-v2')
  await h.live.openAgent('s1')
  await h.live.load()
  assert.deepEqual(h.asked.slice(2), ['GET /phone/api/steps?project=flinki-v2&session=s1&since=9', 'GET /phone/api/steps?project=flinki-v2&session=s1'])
  assert.deepEqual(plain(h.st.zoom.agent.steps), [{ seq: 1, upd: 1, kind: 'said', text: 'new' }])
  assert.equal(h.st.zoom.agent.cursor, 2)
})

test('an agent that is gone keeps its steps and says so; Back goes to the project, then to the list', async () => {
  const h = harness([ok(PROJECT), page(3, [{ seq: 3, upd: 3, kind: 'said', text: 'a' }]), { status: 404, json: { error: 'That agent is not in this project any more.' } }, ok(PROJECT)])
  await h.live.open('flinki-v2')
  await h.live.openAgent('s1')
  await h.live.load()
  assert.equal(h.st.zoom.agent.error, 'That agent is not in this project any more.')
  assert.equal(h.st.zoom.agent.steps.length, 1)
  await h.live.back()
  assert.equal(h.st.zoom.agent, null)
  assert.equal(h.asked.at(-1), 'GET /phone/api/project?id=flinki-v2') // the project is read again on the way back
  assert.equal(h.focused.at(-1), 'agent')
  h.live.back()
  assert.equal(h.st.zoom, null)
  assert.equal(h.live.isOpen(), false)
})

test('a tap is taken only when it is on one of the three hooks', async () => {
  const h = harness([ok(PROJECT), page(1, []), ok(PROJECT)])
  const on = (hook, value) => ({ closest: sel => (sel === hook ? { getAttribute: () => value } : null) })
  assert.equal(h.live.onClick(on('[data-ph-tab]', 'needs')), false)
  assert.equal(h.live.onClick(on('[data-ph-agent]', 's1')), false, 'no project is open: an agent hook is not ours yet')
  assert.equal(h.live.onClick(on('[data-ph-project]', 'flinki-v2')), true)
  await Promise.resolve()
  assert.equal(h.st.zoom.id, 'flinki-v2')
  assert.equal(h.live.onClick(on('[data-ph-agent]', 's1')), true)
  assert.equal(h.st.zoom.agent.session, 's1')
  assert.equal(h.live.onClick(on('[data-ph-zoom-back]', '')), true)
  assert.equal(h.st.zoom.agent, null)
})

// ═══ its place in the page ═══

test('the page loads the script between the Projects tab and the app, and the server serves it', () => {
  const html = read('phone.html')
  const order = [...html.matchAll(/<script src="\/phone\/([^"]+)"><\/script>/g)].map(m => m[1])
  assert.ok(order.indexOf('phone-projects.js') < order.indexOf('phone-zoom.js'), 'after the tab it extends')
  assert.ok(order.indexOf('phone-zoom.js') < order.indexOf('phone-app.js'), 'before the app that makes it')
  assert.match(fs.readFileSync(path.join(ROOT, 'phone-server.mjs'), 'utf8'), /'\/phone\/phone-zoom\.js': \['phone-zoom\.js', 'text\/javascript; charset=utf-8'\]/)
})

test('the app makes one look inside, draws it in the Projects tab, refreshes it at the summary pace and closes it on a tab change', () => {
  const app = read('phone-app.js')
  assert.match(app, /'PhoneProjects', 'PhoneZoom'/)
  assert.match(app, /const zoom = window\.PhoneZoom\.make\(\{ root, st, call, draw, offline: OFFLINE \}\)/)
  assert.match(app, /st\.tab === 'projects' \? \(st\.zoom \? window\.PhoneZoom\.view\(st\.zoom, st\.projects, Date\.now\(\)\) : window\.PhoneProjects\.view\(st\.projects, Date\.now\(\)\)\)/)
  assert.match(app, /if \(zoom\.isOpen\(\)\) return zoom\.load\(\)/)
  assert.match(app, /if \(zoom\.onClick\(t\)\) return/)
  assert.match(app, /st\.sheet = st\.pr = st\.options = st\.zoom = null/)
  assert.equal([...app.matchAll(/projects: null, zoom: null/g)].length, 2) // the state, and signing out forgets it
  assert.ok(!/setInterval/.test(read('phone-zoom.js')), 'no timer of its own: the app polls it')
})

test('the styles are there, and an agent words keep their line breaks', () => {
  const css = read('phone.css')
  for (const cls of ['.ph-zoom-back', '.ph-zoom-title', '.ph-steps', '.ph-step', '.ph-step-time', '.ph-step-who', '.ph-step-mark']) assert.ok(css.includes(`${cls} {`), cls)
  assert.match(/\.ph-step-text\s*\{([^}]*)\}/.exec(css)[1], /white-space:\s*pre-wrap/)
})

test('the id rule of the Look inside button is the project id rule', () => {
  const rule = /export const PROJECT_ID = (\/.+\/)/.exec(fs.readFileSync(path.join(ROOT, 'project-store.mjs'), 'utf8'))[1]
  assert.ok(read('phone-projects.js').includes(`const PROJECT_ID = ${rule}`), 'MUST CHANGE IN LOCKSTEP with project-store.mjs')
})
```

- [ ] **Step 2: Change the two pinned tests of the Projects tab, and the assets list**

In `test/phone-projects-ui.test.mjs`:

(a) Replace the whole test `the phone tab changes nothing: no button, no link, no form` with:

```js
test('the only thing to press on a card is Look inside, and only on a card that can be read and whose id is a project id', () => {
  const h = J.view({ ...DATA, projects: [card(), card({ id: 'side', watched: false }), card({ id: 'Not An Id' }), card({ id: 'gone', broken: true })] }, NOW)
  assert.ok(!/<a |<form|<input/.test(h))
  assert.deepEqual([...h.matchAll(/<button[^>]*>/g)].map(m => m[0]), ['<button type="button" class="ph-btn" data-ph-project="flinki-v2">', '<button type="button" class="ph-btn" data-ph-project="side">'])
  assert.equal([...h.matchAll(/>Look inside</g)].length, 2)
  assert.match(h, /class="ph-proj-tag">not watched</)
})
```

(b) In the last test (`the page loads the tab script, the server serves it, and the app draws and polls it`), replace the line that matches `st\.tab === 'projects' \? window\.PhoneProjects\.view…` with:

```js
  assert.match(app, /window\.PhoneProjects\.view\(st\.projects, Date\.now\(\)\)/)
```

(The two counts in that test stay as they are: `loadProjects()` 5 times and `orch: null, projects: null` twice.)

In `test/phone-server.test.mjs`, in the test `the phone page and its own assets are served, each with its type`, add `'/phone/phone-zoom.js': 'text/javascript',` after the `'/phone/phone-projects.js': 'text/javascript',` entry.

- [ ] **Step 3: Run the tests to verify they fail**

Run: `node --test test/phone-zoom-ui.test.mjs test/phone-projects-ui.test.mjs test/phone-server.test.mjs`
Expected: FAIL. `test/phone-zoom-ui.test.mjs` fails reading `public/phone-zoom.js` (no such file); the Look inside test fails (no button); the assets test fails with a 404.

- [ ] **Step 4: Write `public/phone-zoom.js`**

```js
// The phone's look inside ONE project (GET /phone/api/project) and at one agent's steps (GET /phone/api/steps),
// opened from a card of the Projects tab (phone-projects.js, Look inside). Spec:
// docs/superpowers/specs/2026-12-23-all-projects-design.md, sections 4 and 6.
//
// READ ONLY. The only things to press are Back and See the steps: no Switch, no answer, no link out.
// ⚠️ PHONE FORM: an action is its short label (`Ran: git status`), never its result, and there is no raw line. The
// server sends neither (phone-projects.mjs phoneSteps), and this file draws only the fields it names.
// DELIBERATE DIFFERENCES from the PC's zoom pages (project-zoom.js):
// - steps are NEWEST FIRST, so a refresh adds at the top and the page never has to hold a scroll position;
// - no Load earlier (the newest 200 are kept; the rest is on the PC) and no page for one flow;
// - refreshed at the summary's pace (phone-app.js loadProjects), not every 5 seconds: the phone's reads share one limit;
// - the address stays #projects: a reload, or a tap on the Projects tab, goes back to the list.
// Times are PhoneState.clock and PhoneProjects.stepWhen: no time helper lives here (test/copy.test.mjs).
//
//   PURE: PhoneZoom.view(zoom, projects, now), projectView(zoom, card, now), stepsView(zoom), mergeSteps(old, incoming), KEEP
//   LIVE: PhoneZoom.make({ root, st, call, draw, offline }) -> { isOpen(), open(id), openAgent(sessionId), back(), load(), onClick(target) }
//     st.zoom: null | { id, name, loading, data, error,
//                       agent: null | { session, name, loading, steps, cursor, cutOff, more, unread, ended, error } }
;(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0)
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  const KEEP = 200
  /** A session id as the server holds it (phone-actions.mjs SESSION): only such an id is written into an attribute. */
  const SESSION = /^[A-Za-z0-9_-]{1,100}$/
  const WORDS = { waiting: 'Waiting on you', stuck: 'Stuck', working: 'Working', idle: 'Idle', offline: 'Offline' }

  const sub = (text, cls = '') => `<p class="ph-sub${cls ? ` ${cls}` : ''}">${text}</p>`
  const said = text => `<p class="ph-sub ph-proj-problem" role="status">${esc(text)}</p>`
  const backTo = label => `<button type="button" class="link ph-zoom-back" data-ph-zoom-back>${esc(label)}</button>`
  const title = text => `<h2 class="ph-zoom-title" id="phZoomTitle" tabindex="-1">${esc(text)}</h2>`

  function agentHtml(a, now) {
    const stamp = a.latest ? window.PhoneProjects.stepWhen(a.latest.at, now) : ''
    return '<article class="ph-card ph-proj">' +
      `<div class="ph-proj-head"><span class="ph-proj-name">${esc(a.name)}</span><span class="ph-proj-tag">${a.status === 'busy' ? 'working' : 'idle'}</span></div>` +
      (a.waiting ? '<p class="ph-proj-state ph-proj-waiting">Waiting on you</p>' : '') +
      (a.latest ? sub(`${esc(a.latest.text)}${stamp ? ` · ${esc(stamp)}` : ''}`, 'ph-proj-latest') : '') +
      (SESSION.test(String(a.sessionId ?? '')) ? `<button type="button" class="ph-btn" data-ph-agent="${esc(a.sessionId)}">See the steps</button>` : '') +
      '</article>'
  }

  function flowHtml(f) {
    const s = f.steps || {}
    const bits = [
      ...(f.agent ? [esc(f.agent)] : []),
      `${num(s.done)} of ${plural(num(s.total), 'step')}`,
      ...(num(f.asks) > 0 ? [`${plural(num(f.asks), 'question')} open`] : []),
      ...(f.status === 'blocked' ? ['blocked'] : []),
      ...(f.solo ? ['solo'] : []),
    ]
    return `<article class="ph-card ph-proj ph-proj-small"><span class="ph-proj-name">${esc(f.title)}</span>${sub(bits.join(' · '))}</article>`
  }

  /** Pure: one project. `card` is the card the Projects tab already holds for it (its state in words), or null. */
  function projectView(z, card, now) {
    const d = z.data
    const state = card && Object.hasOwn(WORDS, card.state) ? card.state : ''
    const word = state === 'waiting' ? `${WORDS.waiting}: ${num(card.waiting)}` : state ? WORDS[state] : ''
    const top = backTo('Back to all projects') + title(d?.project?.name || z.name || 'Project') +
      (word ? `<p class="ph-proj-state ph-proj-${state}">${esc(word)}</p>` : '') + (z.error ? said(z.error) : '')
    if (!d) return `<section class="ph-projects ph-zoom">${top}${z.error ? '' : '<p class="ph-line" role="status">Reading the project…</p>'}</section>`
    const agents = Array.isArray(d.agents) ? d.agents : []
    const flows = Array.isArray(d.flows) ? d.flows : []
    const more = d.more || {}
    return `<section class="ph-projects ph-zoom">${top}` +
      (d.project?.missing ? sub('The data folder of this project is missing on the PC.', 'ph-proj-problem') : '') +
      '<h3 class="ph-h">Agents</h3>' + (agents.length ? agents.map(a => agentHtml(a, now)).join('') : sub('No agent is online in this project.')) +
      (num(more.agents) > 0 ? sub(`${plural(num(more.agents), 'more agent')} on the PC.`) : '') +
      '<h3 class="ph-h">Open flows</h3>' + (flows.length ? flows.map(flowHtml).join('') : sub('No open flow.')) +
      (num(more.flows) > 0 ? sub(`${plural(num(more.flows), 'more flow')} on the PC.`) : '') +
      sub(`${num(d.done)} finished in the last 7 days.`) + '</section>'
  }

  function stepHtml(s) {
    const when = `<span class="ph-step-time">${esc(s.t ? window.PhoneState.clock(s.t) : '')}</span>`
    if (s.kind === 'action') {
      const mark = s.failed ? 'failed' : s.running ? 'running' : ''
      return `<li class="ph-step ph-step-action${s.failed ? ' is-failed' : ''}">${when}<span class="ph-step-text">${esc(s.label)}</span>${mark ? `<span class="ph-step-mark">${mark}</span>` : ''}</li>`
    }
    // the class is one of three words chosen here, never the kind as the data spelled it
    const kind = s.kind === 'asked' ? 'asked' : s.kind === 'message' ? 'message' : 'said'
    const who = kind === 'asked' ? 'You' : kind === 'message' ? `From ${s.from || 'another agent'}` : ''
    return `<li class="ph-step ph-step-${kind}">${when}<p class="ph-step-text">${who ? `<span class="ph-step-who">${esc(who)}</span>` : ''}${esc(s.text)}</p></li>`
  }

  /** Pure: one agent's steps, newest first. */
  function stepsView(z) {
    const a = z.agent
    const steps = Array.isArray(a.steps) ? a.steps : []
    const top = backTo(`Back to ${z.data?.project?.name || z.name || 'the project'}`) + title(a.name || 'Agent') +
      sub('Newest first. An action is shown by its name only: results stay on the PC.') +
      (a.ended ? sub('This session has ended.') : '') + (a.error ? said(a.error) : '')
    const body = steps.length ? `<ul class="ph-steps">${[...steps].reverse().map(stepHtml).join('')}</ul>`
      : a.loading ? '<p class="ph-line" role="status">Reading the steps…</p>'
      : a.unread ? sub('The steps cannot be read right now.')
      : a.error ? '' : sub('No step yet.')
    return `<section class="ph-projects ph-zoom">${top}${body}${steps.length && (a.cutOff || a.more) ? sub('Earlier steps are on the PC.') : ''}</section>`
  }

  /** Pure: steps by their number, oldest first. A step that came again (its result arrived) replaces the old one. */
  function mergeSteps(old, incoming) {
    const by = new Map()
    for (const s of [...(Array.isArray(old) ? old : []), ...(Array.isArray(incoming) ? incoming : [])]) if (s && Number.isSafeInteger(s.seq)) by.set(s.seq, s)
    return [...by.values()].sort((x, y) => x.seq - y.seq).slice(-KEEP)
  }

  /** Pure: whichever of the two is open; nothing when none is. */
  function view(z, projects, now) {
    if (!z) return ''
    if (z.agent) return stepsView(z)
    const card = (Array.isArray(projects?.projects) ? projects.projects : []).find(c => c?.id === z.id) || null
    return projectView(z, card, now)
  }

  function make({ root, st, call, draw, offline }) {
    const enc = encodeURIComponent
    const toTop = () => window.scrollTo?.(0, 0)
    const focusTitle = () => root.querySelector('#phZoomTitle')?.focus()
    const byAttr = (name, value) => [...root.querySelectorAll(`[${name}]`)].find(b => b.getAttribute(name) === value)

    async function loadProject() {
      const z = st.zoom
      const r = await call('GET', `/phone/api/project?id=${enc(z.id)}`)
      if (st.zoom !== z || z.agent) return // closed, or gone on to an agent, while this was on its way
      z.loading = false
      if (r.status === 200) Object.assign(z, { data: r.json, error: '' })
      else if (r.status !== 401) z.error = r.status ? r.json.error || 'That project could not be read.' : offline // what is on screen stays
      draw()
    }

    async function loadSteps(again = false) {
      const z = st.zoom
      const a = z.agent
      const fresh = !a.cursor // the newest page, not what changed since
      const r = await call('GET', `/phone/api/steps?project=${enc(z.id)}&session=${enc(a.session)}${fresh ? '' : `&since=${a.cursor}`}`)
      if (st.zoom !== z || z.agent !== a) return
      a.loading = false
      if (r.status === 200) {
        const d = r.json
        const cursor = num(d.cursor)
        // ⚠️ THE NUMBERS STARTED AGAIN: the PC restarted, or read the session file afresh. What is on screen belongs
        // to the old numbering, so it is dropped and the newest page is read once more, without a cursor. ONCE:
        // `again` stops a second round, whatever comes back.
        if (cursor < a.cursor && !again) {
          Object.assign(a, { steps: [], cursor: 0 })
          return loadSteps(true)
        }
        const merged = mergeSteps(a.steps, d.steps)
        // earlier steps exist when the first page said so (a later page always has older steps before it), or when
        // this merge pushed the oldest one on screen out of the kept 200
        const pushedOut = a.steps.length > 0 && merged.length > 0 && merged[0].seq > a.steps[0].seq
        Object.assign(a, {
          steps: merged, cursor, cutOff: d.cutOff === true, more: fresh ? d.more === true : a.more || pushedOut,
          unread: d.unread === true, ended: d.session?.ended === true, name: d.session?.name || a.name, error: '',
        })
      } else if (r.status !== 401) a.error = r.status ? r.json.error || 'Those steps could not be read.' : offline
      draw()
    }

    /** Reads whichever of the two is open again; phone-app.js calls it at the summary's pace. */
    function load() {
      const z = st.zoom
      if (!z) return undefined
      return z.agent ? loadSteps() : loadProject()
    }

    function open(id) {
      const card = (st.projects?.projects || []).find(c => c?.id === id)
      st.zoom = { id, name: card?.name || '', loading: true, data: null, error: '', agent: null }
      draw()
      focusTitle() // the heading takes the focus, so a screen reader starts at the project's name
      toTop()
      return load()
    }

    function openAgent(session) {
      const z = st.zoom
      if (!z) return undefined
      const known = (z.data?.agents || []).find(a => a?.sessionId === session)
      z.agent = { session, name: known?.name || '', loading: true, steps: [], cursor: 0, cutOff: false, more: false, unread: false, ended: false, error: '' }
      draw()
      focusTitle()
      toTop()
      return load()
    }

    /** One level up; the focus goes back to the button that opened the level being left. */
    function back() {
      const z = st.zoom
      if (!z) return undefined
      if (z.agent) {
        const session = z.agent.session
        z.agent = null
        draw()
        ;(byAttr('data-ph-agent', session) || root.querySelector('#phZoomTitle'))?.focus()
        return load()
      }
      st.zoom = null
      draw()
      byAttr('data-ph-project', z.id)?.focus()
      return undefined
    }

    function onClick(t) {
      if (t.closest('[data-ph-zoom-back]')) return back(), true
      const p = t.closest('[data-ph-project]')
      if (p) return open(p.getAttribute('data-ph-project')), true
      const a = t.closest('[data-ph-agent]')
      if (a && st.zoom) return openAgent(a.getAttribute('data-ph-agent')), true
      return false
    }

    return { isOpen: () => !!st.zoom, open, openAgent, back, load, onClick }
  }

  window.PhoneZoom = { view, projectView, stepsView, mergeSteps, KEEP, make }
})()
```

- [ ] **Step 5: Add Look inside to `public/phone-projects.js`**

(a) In the header comment, replace the sentence `READ ONLY and nothing to press: no Switch (it would restart the PC's server), no Add as project, no link.` with:

```js
// READ ONLY. The one thing to press is Look inside, which only reads more (phone-zoom.js: the project's agents and
// open flows, then one agent's steps). No Switch (it would restart the PC's server), no Add as project, no link.
```

and change the last comment line to `//   PURE: PhoneProjects.view(data, now), money(usd), stepWhen(ms, now)`.

(b) Below the `const WORDS = …` line, add:

```js
  /** project-store.mjs PROJECT_ID, MUST CHANGE IN LOCKSTEP: only such an id is written into the button's attribute. */
  const PROJECT_ID = /^[a-z0-9][a-z0-9-]{0,39}$/
  const look = c => (PROJECT_ID.test(String(c.id ?? '')) ? `<button type="button" class="ph-btn" data-ph-project="${esc(c.id)}">Look inside</button>` : '')
```

(c) In `cardHtml`, the last line of the non-broken `return` changes from `(asOf ? sub(\`as of ${esc(asOf)}\`) : '') + '</article>'` to:

```js
      (asOf ? sub(`as of ${esc(asOf)}`) : '') + look(c) + '</article>'
```

(A broken card returns earlier and gets no button: there is nothing inside to read.)

(d) The export becomes `window.PhoneProjects = { view, money, stepWhen }`.

- [ ] **Step 6: Hook it into `public/phone-app.js`**

(a) In the header comment, the line `// - The Projects tab (phone-projects.js) is read only: every project on the PC at once, polled with the summary.` gains two lines below it:

```js
//   Look inside (phone-zoom.js) opens one project, then one agent's steps, in that same tab and at that same pace;
//   a tap on any tab, the Projects tab included, closes it. Still read only.
```

(b) `NEEDS`: add `'PhoneZoom'` right after `'PhoneProjects'`.

(c) In the `const st = { … }` object and in `signedOut`'s `Object.assign(st, { … })`, change `projects: null,` to `projects: null, zoom: null,` (both places).

(d) `loadProjects` becomes:

```js
  async function loadProjects() {
    // looking inside one project (phone-zoom.js): THAT is what is on screen, so that is what is read again
    if (zoom.isOpen()) return zoom.load()
    const r = await call('GET', '/phone/api/projects')
    if (r.status === 200) st.projects = r.json
    draw()
  }
```

(e) In `draw`, the Projects line of the `body` expression becomes:

```js
        : st.tab === 'projects' ? (st.zoom ? window.PhoneZoom.view(st.zoom, st.projects, Date.now()) : window.PhoneProjects.view(st.projects, Date.now()))
```

(f) Below the `const pr = window.PhonePrLive.make(…)` line, add:

```js
  const zoom = window.PhoneZoom.make({ root, st, call, draw, offline: OFFLINE })
```

(g) In `go(tab)`, `st.sheet = st.pr = st.options = null` becomes `st.sheet = st.pr = st.options = st.zoom = null`.

(h) In the click handler, below `if (pr.onClick(t)) return …`, add:

```js
    if (zoom.onClick(t)) return // Look inside, See the steps and Back (phone-zoom.js)
```

- [ ] **Step 7: The script tag, the asset, the styles**

(a) `public/phone.html`: below `<script src="/phone/phone-projects.js"></script>` add `<script src="/phone/phone-zoom.js"></script>`.

(b) `phone-server.mjs` `ASSETS`: below the `'/phone/phone-projects.js'` entry add:

```js
  '/phone/phone-zoom.js': ['phone-zoom.js', 'text/javascript; charset=utf-8'],
```

(c) `public/phone.css`: below the `.ph-proj-totals { … }` line add:

```css

/* ── look inside one project, and an agent's steps (phone-zoom.js) ── */
.ph-zoom-back { justify-self: start; min-height: 44px; padding: 6px 0; }
.ph-zoom-title { margin: 0; font-size: 18px; line-height: 1.3; font-weight: 650; overflow-wrap: anywhere; }
.ph-zoom .ph-h { margin-top: 6px; }
.ph-steps { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.ph-step { display: grid; grid-template-columns: 44px minmax(0, 1fr); gap: 2px 8px; padding: 10px 12px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); font-size: 14px; }
.ph-step-time { font-size: 12px; line-height: 21px; color: var(--muted); font-variant-numeric: tabular-nums; }
.ph-step-text { margin: 0; min-width: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
.ph-step-action .ph-step-text { font-family: var(--mono); font-size: 13px; }
.ph-step-who { display: block; font-size: 12px; color: var(--muted); }
.ph-step-mark { grid-column: 2; font-size: 12px; color: var(--muted); }
.ph-step.is-failed .ph-step-mark { color: var(--bad); }
```

- [ ] **Step 8: Run the tests to verify they pass**

Run: `node --test test/phone-zoom-ui.test.mjs test/phone-projects-ui.test.mjs test/phone-server.test.mjs test/phone-boot.test.mjs test/phone-page.test.mjs test/copy.test.mjs`
Expected: PASS, 0 fail.

- [ ] **Step 9: Add the file to the check list**

Run the helper with `NAME=public/phone-zoom.js`, then `node --test test/check-list.test.mjs && node tools/check.mjs`.
Expected: PASS, and `379 files checked.`

- [ ] **Step 10: Leave the work unstaged for the controller**

The controller commits `public/phone-zoom.js public/phone-projects.js public/phone-app.js public/phone.html public/phone.css phone-server.mjs test/phone-zoom-ui.test.mjs test/phone-projects-ui.test.mjs test/phone-server.test.mjs package.json` with the subject
`On the phone a project card opens the project and then the steps of one agent`.

---

### Task 9: The README, the spec as built, the whole suite and a look in the browser

**Files:**
- Modify: `README.md` (the All projects section, the Phone access section)
- Modify: `docs/superpowers/specs/2026-12-23-all-projects-design.md` (sections 4, 7, 8 and a new closing section)
- Modify: this plan (the results of Steps 4 and 5)

**Interfaces:**
- Consumes: everything Tasks 1 to 8 built. Produces nothing a later task uses.

Steps 1 to 3 are for the implementer. Steps 4 to 6 are the controller's.

- [ ] **Step 1: The README, All projects**

In `README.md`, section `### All projects (#/projects)`, replace the last line of the section,
`Zooming into a project, down to one agent's steps, is the next part and is not built yet.`, with:

```markdown
**Look inside a project without switching.** A card's name is a link. It opens that project on this same page,
whether it is the watched one or not, and nothing is switched or restarted:

- **The project** (`#/projects/<id>`): its agents (working or idle, waiting on you, the latest action) and its
  flows, open first, then the ones finished in the last 7 days. At most 50 flows are listed; the rest are counted.
- **One flow** (`#/projects/<id>/flow/<flow id>`): its steps, its questions and what it recorded, read only. To
  answer a question or change the flow, use **Switch to this project**, which is on every one of these pages.
- **One agent** (`#/projects/<id>/agent/<session id>`): its steps, oldest first, 200 at a time with **Load
  earlier**: what it said, what you asked, and each action as one line (`Ran: git status`, `Read: server.mjs`)
  with its result folded under it. New steps arrive every 5 seconds. A session that has closed keeps its steps,
  marked as ended.
- **The raw line** behind a step (**Show raw**): the exact line of the session file, and of its result, as the
  agent's tool wrote it. A line longer than 256 KB is cut and says so.

**What these pages cannot do, on purpose.** They read and never write: there is no answer box, no tick, no
archive. The lens they read through has no write function (a test fails if one is added).

**A raw line can hold a secret** (a token an agent printed, the contents of a file it read). It is read only when
you press Show raw, it is never stored by the dashboard, it is served only to this PC (`127.0.0.1`), and the phone
has no way to ask for one.

**Limits to know.** The dashboard keeps the newest 500 steps of a session, from the last 4 MB of its file: older
steps say they can no longer be read, and so does a step whose line has moved because the file was rewritten.
A card's latest line now reads like a step (`Ran: npm test`). A project with no git repository, or a moment when
git cannot list the worktrees, shows `The steps cannot be read right now.` An agent named on a flow links to its
steps only when a live session of that project has exactly that name.

Routes, all GET and HEAD only: `/api/lens/<project id>/flows`, `/flow?id=`, `/agents`,
`/steps?session=&since=&before=` and `/raw?session=&seq=`.
```

- [ ] **Step 2: The README, Phone access**

In the `## Phone access` section, find the paragraph that starts `**Every project on the phone.**` and add this paragraph directly after it (after its last line, with one blank line between):

```markdown
**Look inside on the phone.** Each card has **Look inside**. It shows that project's agents and its open flows
(`GET /phone/api/project?id=`), and **See the steps** on an agent shows what that agent said and did, newest
first (`GET /phone/api/steps?project=&session=&since=`). Both are read only and refresh with the rest of the tab.
An action is its short label only (`Ran: git status`), cut to 80 characters; an agent's words are cut to 1,000.
The result of an action and the raw line behind it are never sent to the phone, and the phone has no address that
could ask for either. At most 20 agents, 20 flows and the newest 200 steps; the rest is on the PC.
```

- [ ] **Step 3: The spec as built**

In `docs/superpowers/specs/2026-12-23-all-projects-design.md`:

(a) Section 8 (`## 8. Load`): replace the line
`- Steps are scanned only while a level 3b page asks, and a scan is dropped 2 minutes after the last ask.` with:

```markdown
- Steps are scanned only while a level 3b page (or the phone's steps view) asks. The scan is the ONE cached scan
  per session file that the Agents page and solo walkthroughs share, and it is kept until the server restarts
  (changed while planning Part 2: dropping it would re-read the whole file and restart the step numbers under an
  open page).
```

(b) Section 7 (`## 7. Errors`): in the table, the row `| A step's line can no longer be found in the file | … |` becomes:

```markdown
| A step's line can no longer be found in the file | `This step can no longer be read` under the step (the route answers 410) |
```

and add one row at the end of the table:

```markdown
| No worktree name is known for a project (no git repo, or git failing) | `The steps cannot be read right now.` on the agent's page |
```

(c) At the very end of the file, add:

```markdown

## Part 2 as built: what changed from this design

Decided while planning and building Part 2 (2026-12-23). Each is a deliberate difference from the text above.

1. **A step scan is not dropped after 2 minutes.** See section 8.
2. **Status codes.** A raw line that can no longer be read answers 410; a flow or a session that is not in the
   project answers 404 with `Not found in this project.`; a project that is not in the list answers 404 with
   `This project is no longer in the list.`
3. **A card's latest line reads like a step** (`Ran: git status`, `Read: server.mjs`), on the PC and on the phone,
   where Part 1 wrote the tool's name and its description.
4. **A session that has ended** is found by the project's folder match, the way the Agents page finds one, and
   never when its id is a live session of another project.
5. **The phone** asks for steps at its summary pace, shows them newest first, keeps the newest 200 and has no
   Load earlier. Its one-project view lists open flows only; a flow has no page of its own there.
6. **A flow's agent links to its steps** only when a live session of the project has exactly that name.
7. **The zoom pages are drawn inside the All projects section**: the rail stays on All projects, and the address
   is `#/projects/<id>[/flow/<flow id> | /agent/<session id>]`.
```

- [x] **Step 4 (controller): The whole suite and the syntax check**

Run: `node --test --test-reporter=tap test/*.test.mjs 2>&1 | grep -E "^not ok|^# (pass|fail)"`
Expected: `# fail 0`, and a pass count above the 4456 of Part 1.

Run: `node tools/check.mjs`
Expected: `379 files checked.`

- [x] **Step 5 (controller): A look in the browser, on its own server**

Never on ports 4317 or 4318. The worktree's `config.json` already says port 4319, phone off, no collections.

1. Make scratch data: a temp folder with a `projects.json` that lists TWO projects (the worktree itself as the watched one and a second folder with a few flow files: one open with a question, one blocked, one finished today, one solo), following the file shapes `project-store.mjs` and `flows.mjs` validate. Start: `FACTORY_DATA_DIR=<scratch> YZ_KEEP_ALIVE=0 node server.mjs` from the worktree.
2. Open `http://localhost:4319/#/projects`. Check, at 1280 px and at 390 px, in light and in dark:
   - a card's name is a link and opens `#/projects/<id>` for both projects; the rail stays on All projects; the crumbs lead back;
   - the project page lists agents and flows; a flow opens level 3a read only (no answer box, no tick); Switch to this project is there for the project that is not watched;
   - an agent opens level 3b; steps arrive without a reload; Load earlier adds older steps above and keeps the place; a failed action is marked;
   - Show raw unfolds the line and its result, folds again, and a cut line says so;
   - a wrong id in the address (`#/projects/nope`, `#/projects/<id>/agent/nope`, `#/projects/<id>/flow/nope`) shows the plain sentence with its link back;
   - Tab reaches every link and button in order and the focus is visible; Back and Forward in the browser move between the levels.
3. `curl -s -o /dev/null -w "%{http_code}" -H "Host: evil.example" "http://127.0.0.1:4319/api/lens/<id>/raw?session=x&seq=1"` answers 403; `-X POST` on any `/api/lens/` address answers 405.
4. Nothing was written into the looked-at project: `git -C <second folder> status --short` and a listing of its data folder are the same before and after.
5. Stop the server (whatever listens on 4319, by its process id) and delete the scratch folder.

The phone's two views cannot be opened here (phone access is off on the test server): they are covered by `test/phone-zoom.test.mjs` and `test/phone-zoom-ui.test.mjs`, and are for the user to try on the real phone.

- [x] **Step 6 (controller): Record the results here, and commit**

Write the pass count, the file count and what Step 5 showed (and anything it could not show) below this step. Commit `README.md docs/superpowers/specs/2026-12-23-all-projects-design.md docs/superpowers/plans/2026-12-23-all-projects-part-2.md` with the subject
`Describe looking inside a project, and record what changed from the design`.

## Checks, as run

Run on 2026-12-23 from this worktree at `73b8721` plus the README and design changes of this task.

**The suite and the syntax check**

- The whole suite: 4556 pass, 0 fail.
- `node tools/check.mjs`: 379 files checked.

**The browser check**

Its own server on port 4319, started twice with made-up data in a scratch folder; the dashboard on port 4317 was not touched. Two projects: Alpha (the primary one, whose config points at a real folder with three live sessions) and Beta, named `Beta <two>`, with four made-up flows (one with an open question, one blocked, one finished today, one solo) and a git folder of its own. The first run watched Alpha and looked at Beta. The second run watched Beta and looked at Alpha, so the agents, steps and raw line of a project that is NOT watched were read too. Chromium through Playwright.

- **All projects.** A card's name is a link to `#/projects/<id>` for both projects. The name `Beta <two>` is drawn as text.
- **The project page.** The crumbs lead back, the rail stays on All projects, and the header shows the project's name. It lists the agents (three live sessions for Alpha, `No agent online.` for Beta) and the flows, open first and then `Finished in the last 7 days`. The project that is not watched has Switch to this project; the watched one has Open the full page.
- **One flow.** Its steps, questions and note, read only: no input, no tick, nothing to press but the crumbs and Switch. A flow title holding `<b>` is drawn as text.
- **One agent.** The steps come oldest first, as said, action and message lines; an action shows the first line of its result, and a failed one is marked `failed`. New steps arrived without a reload (115, then 117, then 119 while the session worked). A session whose kept steps do not reach its start says `Earlier steps are not kept.`
- **Load earlier.** No live session had more than 200 kept steps, so the button never showed by itself. It was shown by shortening ONLY the first page of one agent to its newest 20 steps inside the browser; the read for the earlier page was the real server's. Pressing it with the keyboard put 99 older steps above, in order and with no step twice, the step that was first stayed in view, and the button gave way to `Earlier steps are not kept.`
- **Show raw.** It unfolds `The call` and `Its result` (or `The line` for words) as indented text with no markup inside, the button says Hide raw and keeps the focus, and folding it empties the box. An unfolded line stayed open over two refreshes and was gone from the page after leaving it. A cut line (over 256 KB) was not met in the real data: the tests cover it.
- **Wrong addresses.** `#/projects/nope` and `#/projects/NOPE!` say `This project is no longer in the list.` with a link to All projects. A wrong agent or flow id says `Not found in this project.` with a link back to the project.
- **Back and Forward** in the browser move between the levels.
- **Keyboard.** Tab reaches the crumbs, the button of the bar, each agent or each Show raw in order; every stop shows the focus ring; no element has a tab order of its own.
- **Widths and themes.** At 1280 px and at 390 px, in light and in dark, the project, flow and agent pages have no sideways scroll, and the text keeps the theme's own ink and muted colours.
- **The console** showed only the refused reads that the wrong addresses cause (404), and the reads refused while the test server was stopped between the two runs.

**The routes**

- `/api/lens/<id>/raw` with a Host that is not this PC (`evil.example`, with and without the port, and the tailnet address) answers 403; so does `/steps` with such a Host, at the server's own door. From this PC it answers 200.
- POST, PUT and DELETE on all five addresses answer 405. HEAD answers 200.
- A session of Alpha asked through Beta answers 404, for steps and for the raw line. A step number that is not kept answers 410. Ids with `../` in them answer 404.
- `steps?before=50` answers the steps below 50, oldest first.
- The test server listened on 127.0.0.1:4319 only. No phone listener was opened.

**Nothing was written into a project that was only looked at**

- Run 1 (Beta looked at): the listing of `projects/beta` and `git status` of its folder were the same before and after, and no flow file changed.
- Run 2 (Alpha looked at): no file under its `flows` folder changed, and `git status` of its real folder was the same before and after.
- The watched project wrote its usual files into the scratch folder in each run (a solo walkthrough for a live session, the token index, the relay marking a made-up answer as not delivered). That is the dashboard watching a project, not the lens.

**Found by this check**

- The page header keeps the name of the last project when an address is wrong or a read fails (it said `Alpha` over `This project is no longer in the list.`). Already on the list for the final fix.

**Not checked**

- The phone's two views (Look inside, See the steps). Phone access stays off on the test server. `test/phone-zoom.test.mjs` and `test/phone-zoom-ui.test.mjs` pass, but nobody has seen them on a real phone.
- A screen reader.
- Load earlier with a real session of more than 200 kept steps, and a raw line that is really cut.

## After the final review

Run on 2026-12-23 at the head of the branch, after the one fix round of the final review.

- The whole suite: 4576 pass, 0 fail (20 new tests). `node tools/check.mjs`: 379 files checked.
- A second look in the browser, on its own server on port 4319 with made-up data (the dashboard on port 4317 was not touched):
  - The header says `All projects` over a project that is no longer in the list, the name of the project over an item that is not found, and `Project` while a page is being read. `#/projects?zoom=x` is the plain list.
  - The steps answer carries an epoch. A raw line asked with the current epoch answers 200, with an old or an empty one 410, with none 200, and from a Host that is not this PC 403 even with the right epoch.
  - An agent page left open while the test server was stopped and started again began its list again by itself: 150 steps, none twice, in order, the raw box that had been open closed. Show raw afterwards showed the line of its own step.
- Left as known gaps, both small: Load earlier pressed between a restart and the next read of the page mixes two numberings for up to 5 seconds, and a phone list after a burst of more than 200 changes can miss steps between its one or two oldest lines and the rest. The README says both.
- Still not checked: the two phone views on a real phone, and a screen reader.
