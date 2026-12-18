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
