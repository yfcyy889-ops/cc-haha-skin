/**
 * Drafts kept in this browser (IndexedDB), shared by the site and the studio.
 * Nothing here leaves the device. Pictures are stored as Blobs next to the
 * draft that uses them, so a big photo no longer pushes a draft out of storage.
 *
 * drafts: { id, name, createdAt, updatedAt, state, picture: Blob|null, thumb, swatch }
 * inbox:  a file handed from one page to another: a picture for the studio
 *         (key "picture") or a finished pack for the submit page (key "pack")
 */

const DB_NAME = 'cc-haha-skin'
const DB_VERSION = 1
let dbPromise = null

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('indexedDB unavailable')); return }
      let req
      try { req = indexedDB.open(DB_NAME, DB_VERSION) } catch (e) { reject(e); return }
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('inbox')) db.createObjectStore('inbox', { keyPath: 'key' })
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
      req.onblocked = () => reject(new Error('indexedDB blocked'))
    })
    dbPromise.catch(() => { dbPromise = null })
  }
  return dbPromise
}

async function store(name, mode = 'readonly') {
  const db = await open()
  return db.transaction(name, mode).objectStore(name)
}

/** Whether drafts can be kept at all (private windows and some embedded browsers refuse). */
export async function available() {
  try { await open(); return true } catch { return false }
}

export function newDraftId() {
  const rand = crypto.getRandomValues(new Uint32Array(2))
  return 'd-' + Date.now().toString(36) + '-' + rand[0].toString(36) + rand[1].toString(36).slice(0, 4)
}

/** Every draft, most recently changed first. */
export async function listDrafts() {
  const all = await request((await store('drafts')).getAll())
  return all.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
}

export async function getDraft(id) {
  return (await request((await store('drafts')).get(id))) || null
}

export async function putDraft(draft) {
  await request((await store('drafts', 'readwrite')).put(draft))
}

export async function deleteDraft(id) {
  await request((await store('drafts', 'readwrite')).delete(id))
}

/** Hand a file to another page (the home page's drop zone to the studio, the studio to the submit page). */
export async function putInbox(blob, key = 'picture') {
  await request((await store('inbox', 'readwrite')).put({ key, blob, at: Date.now() }))
}

/** Take the file waiting in the inbox, if any. It is removed as it is taken. */
export async function takeInbox(key = 'picture') {
  const s = await store('inbox', 'readwrite')
  const item = await request(s.get(key))
  await request(s.delete(key))
  // A picture left waiting for more than an hour was not meant for this visit.
  return item && Date.now() - item.at < 60 * 60 * 1000 ? item.blob : null
}
