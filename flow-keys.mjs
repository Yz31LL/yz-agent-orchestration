// Which task a transcript event belongs to, and what kind of step it is. Shared by the Flow view (flow.mjs) and
// solo walkthroughs (solo-flow.mjs), so both read a transcript the same way. Moved here from flow.mjs unchanged.
//
// Which task: a worktree path in the event (its branch's ticket ids), else a ticket id it names (prompts,
// messages, commands, paths; never the agent's own prose), else the task of the event before it. A prompt or
// message that names nothing takes the task of what comes right after it; with nothing named after it either,
// the key is 'none'.
// Pure: events in, keys and items out.

import path from 'node:path'

import { OUTCOME } from './flow-nodes.mjs'
import { testOutcome } from './report.mjs'
import { idsInBranch, idsInText } from './transcripts.mjs'

const WORKTREE_IN_TEXT = /\.claude[\\/]+worktrees[\\/]+([A-Za-z0-9+._-]+)/g
const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit'])
const EXPLORE_TOOLS = { Read: 'read', Grep: 'search', Glob: 'search', WebFetch: 'web', WebSearch: 'web', LS: 'read' }
// Harness plumbing, not work on a task.
const SKIP_TOOLS = new Set([
  'ToolSearch', 'TaskStop', 'TodoWrite', 'Skill', 'EnterWorktree', 'ExitWorktree', 'Monitor', 'Artifact', 'ArtifactComments',
  'ArtifactData', 'AskUserQuestion', 'ExitPlanMode', 'EnterPlanMode', 'TaskOutput', 'BashOutput', 'KillShell', 'KillBash',
])
const GIT_STEP = /^(?:\w+=\S*\s+)*git\s+(?:(?:-C\s+(?:"[^"]*"|'[^']*'|\S+)|-c\s+\S+|--no-pager)\s+)*(commit|merge|push|cherry-pick)(?![\w-])(.*)$/
const SHELL_EDIT =
  /\bsed\s+(?:-\w+\s+)*-i|\bperl\s+-\w*i|\.write_text\(|\.write\(|open\([^)]*['"][wa]\+?['"]|\b(?:Set|Add)-Content\b|\bOut-File\b|\bgit\s+apply\b|\bcat\s*>\s*["']?[\w./\\-]/
const COMMIT_IN_RESULT = /\[([^\]\s]+)(?: \([^)]*\))? ([0-9a-f]{7,40})\] ([^\n]*)/g
const LOG_PATH = /(?:[A-Za-z]:)?[\\/][^\s"'`;|&<>()]+\.(?:log|txt|output|out)\b/gi

const clip = (s, n) => {
  s = String(s ?? '').trim()
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}
const ms = iso => (iso ? new Date(iso).getTime() : NaN)

// ─── commands ─────────────────────────────────────────────────────────────────

/** The git steps of a command line that change history: commit, merge, push, cherry-pick. */
export function gitSteps(command) {
  return String(command || '')
    .split(/&&|\|\||;|\n/)
    .map(s => s.trim().replace(/^\(+/, ''))
    .map(s => GIT_STEP.exec(s))
    .filter(Boolean)
    .map(m => ({ verb: m[1], args: m[2] }))
}

/** Branch names among a git step's arguments (flags and quoted messages dropped). */
function refsIn(args) {
  return String(args)
    .replace(/"[^"]*"|'[^']*'/g, ' ')
    .split(/\s+/)
    .filter(a => a && !a.startsWith('-') && !/^(origin|HEAD|2>&1|>|\d)$/.test(a) && /^[\w./+-]+$/.test(a))
}

function commitsInResult(result) {
  return [...String(result || '').matchAll(COMMIT_IN_RESULT)].map(m => ({ branch: m[1], sha: m[2], subject: clip(m[3], 160) }))
}

const normPath = p => p.replace(/\\/g, '/').toLowerCase()
/** A fork's first prompt carries the harness's own boilerplate block; the brief is what follows. */
const harnessFree = text => String(text || '').replace(/<fork-boilerplate>[\s\S]*?<\/fork-boilerplate>/g, '').trim()

// ─── one lane ─────────────────────────────────────────────────────────────────

/**
 * A background test run says nothing about pass or fail; the agent reads its
 * log later. Finds that later read (a command or Read naming a log path the test
 * wrote) and judges the test by what it showed.
 */
export function resolveBackgroundTests(events) {
  events.forEach((e, i) => {
    if (e.kind !== 'tool' || !e.testing) return
    const outcome = OUTCOME[testOutcome(e)]
    if (outcome === 'pass' || outcome === 'fail') return
    // Literal log files, and log folders held in shell variables (LOG="C:/.../run-logs").
    const files = [...`${e.command || ''}\n${e.result || ''}`.matchAll(LOG_PATH)].map(m => normPath(m[0])).filter(p => !p.includes('$') && p.length > 12)
    const dirs = [...String(e.command || '').matchAll(/\b[A-Z_]+="([^"$]+)"/g)]
      .map(m => normPath(m[1]).replace(/\/+$/, ''))
      .filter(d => d.length > 20 && /[\\/]/.test(d) && !/\/(scratchpad|tmp|temp)$/.test(d))
    const paths = [...files, ...dirs]
    if (!paths.length) return
    const until = ms(e.t) + 3 * 3600_000
    for (const later of events.slice(i + 1, i + 250)) {
      if (ms(later.t) > until) break
      if (later.kind !== 'tool' || later.result == null) continue
      const hay = normPath(`${later.command || ''} ${later.file || ''}`)
      if (!paths.some(p => hay.includes(p))) continue
      const verdict = OUTCOME[testOutcome({ doneAt: later.doneAt || later.t, result: later.result, isError: false })]
      if (verdict === 'pass' || verdict === 'fail') {
        e._later = { verdict, t: later.t, result: later.result }
        return
      }
    }
  })
}

export function classify(e, lane, ctx) {
  const t = e.t
  if (e.kind === 'text') return { type: 'note', t, text: e.text }
  if (e.kind === 'user') return { type: 'brief', t, from: lane.briefFrom, text: harnessFree(e.text), ev: e }
  if (e.kind === 'msg-in') {
    const from = e.from === 'a subagent' ? 'a subagent' : ctx.nameOf(e.fromSocket, e.from)
    return { type: from === ctx.coordinator || from === 'You' ? 'brief' : 'heard', t, from, text: e.text, ev: e }
  }
  if (e.kind !== 'tool') return null
  const tool = e.tool
  if (EDIT_TOOLS.has(tool)) return { type: 'edit', t, file: e.file, n: e.edits?.length || 1, ev: e }
  if (tool === 'Bash' || tool === 'PowerShell') {
    const steps = gitSteps(e.command)
    const has = v => steps.some(s => s.verb === v)
    if (has('commit') || has('cherry-pick')) return { type: 'commit', t, ev: e, commits: commitsInResult(e.result), pushed: has('push') }
    if (has('merge')) return { type: 'merge', t, ev: e, branches: steps.filter(s => s.verb === 'merge').flatMap(s => refsIn(s.args)), pushed: has('push') }
    if (has('push')) return { type: 'push', t, ev: e, refs: steps.filter(s => s.verb === 'push').flatMap(s => refsIn(s.args)) }
    if (e.testing) return { type: 'test', t, ev: e }
    if (SHELL_EDIT.test(e.command || '')) return { type: 'edit', t, shell: true, ev: e }
    return { type: 'explore', t, what: 'command', ev: e }
  }
  if (tool === 'Agent' || tool === 'Task') return { type: 'spawn', t, ev: e }
  if (tool === 'SendMessage') return { type: 'message', t, to: ctx.nameOf(e.to, e.to), toSub: ctx.subById.has(e.to) ? e.to : '', text: e.text, ev: e }
  if (tool === 'SubagentHandback') return { type: 'message', t, to: lane.parentLabel || 'its parent', text: e.text, ev: e, handback: true }
  if (SKIP_TOOLS.has(tool)) return null
  if (EXPLORE_TOOLS[tool]) return { type: 'explore', t, what: EXPLORE_TOOLS[tool], ev: e }
  if (tool.startsWith('mcp__playwright__')) return { type: 'explore', t, what: 'browser', ev: e }
  return { type: 'explore', t, what: 'other', ev: e }
}

/** The task an event names by itself, or null. Candidates when it names several ids. */
export function explicitKey(e, ctx) {
  if (e.kind === 'text') return null
  const hay = [e.file, e.command, e.kind === 'tool' && e.tool !== 'SendMessage' ? e.summary : '', e.kind !== 'tool' || e.spawn || e.tool === 'SendMessage' ? e.text : '']
    .filter(Boolean)
    .join('\n')
  if (!hay) return null
  for (const m of hay.matchAll(WORKTREE_IN_TEXT)) {
    const name = m[1].replace(/[.]+$/, '')
    const ids = ctx.idsOfTree(name)
    return { keys: [ids.length ? ids.join('+') : `wt:${name}`] }
  }
  const ids = idsInText(hay)
  return ids.length ? { keys: [...new Set(ids.map(ctx.keyOfId))] } : null
}

/** Task key per event: named, else carried forward, else taken from what follows a brief. */
export function keyEvents(events, ctx) {
  const isBrief = e => e.kind === 'user' || e.kind === 'msg-in'
  const out = new Array(events.length).fill(null)
  let cur = null
  events.forEach((e, i) => {
    const named = explicitKey(e, ctx)
    if (named) cur = named.keys.includes(cur) ? cur : named.keys[0]
    else if (isBrief(e)) cur = null
    out[i] = cur
  })
  let next = null
  for (let i = events.length - 1; i >= 0; i--) {
    if (out[i]) next = out[i]
    else out[i] = next
    if (isBrief(events[i]) && !explicitKey(events[i], ctx)) next = null
  }
  return out.map(k => k || 'none')
}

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
