import { strict as assert } from 'node:assert'
import { describe, it } from 'node:test'
import { exportGhostty, exportVSCode, exportWindowsTerminal, generate } from '../src/index.ts'

const inp = { mode: 'dark' as const, nh: 260, nc: 0.012, ah: 270, acc: 0.13 }
const t = generate(inp, 'dark')

describe('exports to other tools', () => {
  it('VS Code gets editor, sidebar and all 16 terminal colours', () => {
    const c = JSON.parse(exportVSCode(t, inp, 'dark'))['workbench.colorCustomizations']
    assert.equal(c['editor.background'], t.bg)
    assert.equal(Object.keys(c).filter(k => k.startsWith('terminal.ansi')).length, 16)
  })
  it('Windows Terminal gets a named scheme', () => {
    const s = JSON.parse(exportWindowsTerminal(t, inp, 'dark', '夜 · 群青'))
    assert.equal(s.name, '夜 · 群青')
    assert.equal(s.red, t['er-ink'])
  })
  it('Ghostty gets 4 base lines and a 16-colour palette', () => {
    const lines = exportGhostty(t, inp, 'dark').split('\n')
    assert.equal(lines.length, 20)
    assert.equal(lines.filter(l => l.startsWith('palette = ')).length, 16)
  })
})
