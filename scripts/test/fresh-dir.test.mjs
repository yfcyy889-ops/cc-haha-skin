// Tests for scripts/fresh-dir.mjs: a real folder, and a Windows folder that
// lingers after being deleted (simulated).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { freshDir } from '../fresh-dir.mjs'

const temps = []
afterEach(() => { for (const d of temps.splice(0)) fs.rmSync(d, { recursive: true, force: true }) })
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fresh-dir-')); temps.push(d); return d }
const err = code => Object.assign(new Error(code), { code })

/** The real fs, except that the folder "stays" for `times` attempts after each delete. */
function lingering(times, code = 'EEXIST') {
  const calls = []
  let left = times
  return {
    calls,
    fsApi: {
      rmSync: (...a) => { calls.push('rm'); return fs.rmSync(...a) },
      mkdirSync: (p, o) => {
        if (!o?.recursive) {
          calls.push('mkdir')
          if (left > 0) { left--; throw err(code) }
        }
        return fs.mkdirSync(p, o)
      },
    },
  }
}

describe('freshDir', () => {
  it('replaces a folder and its contents with an empty one, creating parents', () => {
    const root = tmp()
    const dir = path.join(root, 'dist', 'site')
    freshDir(dir)
    fs.mkdirSync(path.join(dir, 'engine'))
    fs.writeFileSync(path.join(dir, 'engine', 'a.js'), 'x')
    freshDir(dir)
    assert.deepEqual(fs.readdirSync(dir), [])
  })

  it('waits while a deleted folder lingers (EEXIST, EPERM), then goes on', () => {
    for (const code of ['EEXIST', 'EPERM']) {
      const dir = path.join(tmp(), 'site')
      const sleeps = []
      const sim = lingering(3, code)
      freshDir(dir, { fsApi: sim.fsApi, sleep: ms => sleeps.push(ms) })
      assert.ok(fs.statSync(dir).isDirectory())
      assert.equal(sim.calls.filter(c => c === 'mkdir').length, 4)
      assert.deepEqual(sleeps, [100, 100, 100])
    }
  })

  it('gives up with a message that says what to close', () => {
    const dir = path.join(tmp(), 'site')
    const sim = lingering(Infinity)
    assert.throws(() => freshDir(dir, { fsApi: sim.fsApi, sleep: () => {}, waitMs: 500 }), /删不掉.*（EEXIST）.*关掉打开着它的程序/)
  })

  it('does not hide other errors', () => {
    const dir = path.join(tmp(), 'site')
    const fsApi = { rmSync: () => { throw err('ENAMETOOLONG') }, mkdirSync: fs.mkdirSync }
    assert.throws(() => freshDir(dir, { fsApi, sleep: () => {} }), /ENAMETOOLONG/)
  })
})
