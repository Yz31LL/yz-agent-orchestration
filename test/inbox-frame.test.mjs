// Tests for the Inbox's place in the dashboard: the server mounts its route, and (Task 7) the page has its button,
// its section, its scripts and its command. Source text only: nothing is started.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8')

test('the server makes the inbox route once, on the real sources, and answers it', () => {
  const server = read('server.mjs')
  assert.match(server, /import \{ makeInboxServer \} from '\.\/inbox-wiring\.mjs'/)
  assert.equal(server.split('makeInboxServer(').length, 2, 'made once')
  assert.match(server, /const inboxServer = makeInboxServer\(\{ port: PORT, git, getStatus, predictRoute, prListRoute, health: \(\) => insightServer\.health\(\) \}\)/)
  assert.match(server, /if \(await inboxServer\.handle\(req, res, url\)\) return/)
  assert.ok(server.indexOf('const insightServer = makeInsightServer(') < server.indexOf('const inboxServer = makeInboxServer('), 'after the insight server it reads the watchdog from')
})

test('the insight server hands out the watchdog view the inbox reads', () => {
  // the RETURN line itself: the digest's providers already hold `health: () => runner.view(),` for another reason
  assert.match(read('insight-wiring.mjs'), /return \{ route, [^\n]*health: \(\) => runner\.view\(\) \}/)
})

test('the wiring gives the route every source it reads, and never a write', () => {
  const wiring = read('inbox-wiring.mjs')
  for (const name of ['human', 'outputs', 'flows', 'alerts', 'health', 'suggestions', 'prs', 'digest', 'chat', 'agents']) assert.match(wiring, new RegExp(`\\b${name}:`), name)
  assert.doesNotMatch(wiring, /writeFlow|writeAtomic|decide\(|claudeRun/)
})
