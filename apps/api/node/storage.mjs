// Storage for running the API on Node: a SQLite file (node:sqlite, built into
// Node 22.5+) and a folder of files. Both implement the interfaces in
// apps/api/src/types.ts.
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { dirname, join } from 'node:path'

/** @returns {import('../src/types.ts').Db & { close(): void }} */
export function openSqlite(path) {
  const db = new DatabaseSync(path)
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA busy_timeout = 5000')
  const cache = new Map()
  const prep = sql => {
    let s = cache.get(sql)
    if (!s) { s = db.prepare(sql); cache.set(sql, s) }
    return s
  }
  const plain = row => (row ? { ...row } : null)
  return {
    async get(sql, ...params) { return plain(prep(sql).get(...params)) },
    async all(sql, ...params) { return prep(sql).all(...params).map(plain) },
    async run(sql, ...params) { return { changes: Number(prep(sql).run(...params).changes) } },
    async batch(statements) {
      db.exec('BEGIN IMMEDIATE')
      try {
        for (const s of statements) prep(s.sql).run(...s.params)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
    close() { db.close() },
  }
}

const TYPES = { zip: 'application/zip', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg' }
const KEY = /^(?:(packs|media)\/[0-9a-f]{64}|ai-jobs\/[A-Za-z0-9_-]{4,96})\.(zip|webp|png|jpg)$/

/** @returns {import('../src/types.ts').Blobs} */
export function fileBlobs(root) {
  const pathOf = key => {
    if (!KEY.test(key)) throw new Error(`unexpected storage key: ${key}`)
    return join(root, key)
  }
  return {
    async put(key, data) {
      const file = pathOf(key)
      await mkdir(dirname(file), { recursive: true })
      const tmp = `${file}.${process.pid}.${Date.now()}.${randomBytes(6).toString('hex')}.tmp`
      await writeFile(tmp, data)
      await rename(tmp, file) // content-addressed, so replacing is harmless; rename keeps readers from seeing half a file
    },
    async get(key) {
      try {
        const data = await readFile(pathOf(key))
        return { data: new Uint8Array(data), contentType: TYPES[key.split('.').pop()] }
      } catch (e) {
        if (e.code === 'ENOENT') return null
        throw e
      }
    },
    async delete(key) { await rm(pathOf(key), { force: true }) },
  }
}
