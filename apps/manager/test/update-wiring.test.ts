import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parsePageMessage } from '../src/manager.ts'

describe('update messages from the isolated theme panel', () => {
  it('accepts only fixed update commands, boolean preferences and bounded package bytes', () => {
    assert.deepEqual(parsePageMessage('{"t":"update-check"}'), { t: 'update-check' })
    assert.deepEqual(parsePageMessage('{"t":"update-download"}'), { t: 'update-download' })
    assert.deepEqual(parsePageMessage('{"t":"update-config","autoCheck":false,"autoInstall":true}'), { t: 'update-config', autoCheck: false, autoInstall: true })
    assert.deepEqual(parsePageMessage('{"t":"update-import","data":"YWJj"}'), { t: 'update-import', data: 'YWJj' })
    for (const message of [
      { t: 'update-config', autoInstall: 'yes' }, { t: 'update-config', url: 'https://evil.example' },
      { t: 'update-check', url: 'https://evil.example' }, { t: 'update-import', data: '../x' },
      { t: 'update-run', file: 'calc.exe' }, { t: 'update-import', path: 'C:/other.zip' },
    ]) assert.equal(parsePageMessage(JSON.stringify(message)), null)
  })
})
