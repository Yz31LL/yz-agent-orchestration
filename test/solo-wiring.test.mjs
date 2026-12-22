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
  assert.ok(server.indexOf('const soloWatch = makeSoloWatch({') >= 0, 'the watcher is built at all') // or -1 < anything would pass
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
