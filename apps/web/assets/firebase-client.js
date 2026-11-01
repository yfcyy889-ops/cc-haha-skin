// The server owns Firebase integration. This browser tab only retains its
// short-lived ID token; passwords and refresh tokens are never stored here.
const KEY = 'cc-haha-email-auth'
let session = null
let loaded = false

export function clearEmailAuth() {
  session = null; loaded = true
  try { sessionStorage.removeItem(KEY) } catch { /* memory-only browser */ }
}

export function saveEmailAuth(value) {
  if (!value || typeof value.idToken !== 'string' || !/^[A-Za-z0-9_.-]+$/.test(value.idToken) ||
      !Number.isFinite(value.expiresAt) || value.expiresAt <= Date.now()) throw new Error('Invalid email session')
  const next = { idToken: value.idToken, expiresAt: Math.min(value.expiresAt, Date.now() + 3600_000) }
  try {
    const text = JSON.stringify(next)
    sessionStorage.setItem(KEY, text)
    if (sessionStorage.getItem(KEY) !== text) throw new Error('Session storage unavailable')
  } catch {
    clearEmailAuth()
    throw new Error('session-storage-unavailable')
  }
  session = next; loaded = true
}

export function emailAuthHeaders(url) {
  // Even callers that accidentally pass an external URL must never send a token there.
  if (new URL(url, location.href).origin !== location.origin) return {}
  if (!loaded) {
    loaded = true
    try { session = JSON.parse(sessionStorage.getItem(KEY)) } catch { session = null }
  }
  if (!session) return {}
  if (typeof session.idToken !== 'string' || !/^[A-Za-z0-9_.-]+$/.test(session.idToken) ||
      !Number.isFinite(session.expiresAt) || session.expiresAt <= Date.now() || session.expiresAt > Date.now() + 3600_000) {
    clearEmailAuth(); return {}
  }
  return { Authorization: `Bearer ${session.idToken}` }
}
