/*
 * Local draft persistence. The brief, the active type style, look and clip
 * metadata live in IndexedDB, and clip files are kept too when they fit inside a
 * draft budget.
 * If storage is unavailable (private mode, quota), every call fails quietly and
 * the studio keeps working without persistence.
 */
const DB_NAME = 'vyra-studio'
const DB_VERSION = 1
const CLIPS_STORE = 'clips'
const SESSION_STORE = 'session'
const KEY = 'current'

export const DRAFT_BLOB_CAP = 480 * 1024 * 1024

let dbPromise = null

function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('No IndexedDB'))
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(CLIPS_STORE)) db.createObjectStore(CLIPS_STORE)
      if (!db.objectStoreNames.contains(SESSION_STORE)) db.createObjectStore(SESSION_STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open draft storage.'))
  }).catch((error) => {
    dbPromise = null
    throw error
  })
  return dbPromise
}

function write(store, value) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite')
        tx.objectStore(store).put(value, KEY)
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      }),
  )
}

function read(store) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readonly')
        const request = tx.objectStore(store).get(KEY)
        request.onsuccess = () => resolve(request.result ?? null)
        request.onerror = () => reject(request.error)
      }),
  )
}

function serializeClips(clips) {
  let budget = DRAFT_BLOB_CAP
  return clips.map((clip) => {
    const file = clip.file
    const keepBlob = Boolean(file && file.size) && budget >= file.size
    if (keepBlob) budget -= file.size
    return {
      id: clip.id,
      name: clip.name,
      size: clip.size,
      type: clip.type,
      width: clip.width,
      height: clip.height,
      duration: clip.duration,
      aspect: clip.aspect,
      orientation: clip.orientation,
      thumb: clip.thumb,
      brightness: clip.brightness,
      detail: clip.detail,
      motion: clip.motion,
      curve: clip.curve,
      analysed: clip.analysed,
      hasBlob: keepBlob,
      blob: keepBlob ? file : null,
    }
  })
}

export function hydrateClips(records) {
  const clips = []
  const missing = []
  for (const record of records ?? []) {
    if (!record?.blob) {
      missing.push(record?.name ?? 'a clip')
      continue
    }
    const { blob, hasBlob: _hasBlob, ...meta } = record
    void _hasBlob
    clips.push({
      ...meta,
      file: blob,
      src: URL.createObjectURL(blob),
    })
  }
  return { clips, missing }
}

export async function saveDraftClips(clips) {
  try {
    await write(CLIPS_STORE, serializeClips(clips))
    return true
  } catch {
    return false
  }
}

export async function saveDraftSession(session) {
  try {
    await write(SESSION_STORE, session)
    return true
  } catch {
    return false
  }
}

export async function loadDraft() {
  try {
    const [clips, session] = await Promise.all([read(CLIPS_STORE), read(SESSION_STORE)])
    return { clips: clips ?? [], session: session ?? null }
  } catch {
    return { clips: [], session: null }
  }
}

export async function clearDraft() {
  try {
    const db = await openDb()
    await new Promise((resolve) => {
      const tx = db.transaction([CLIPS_STORE, SESSION_STORE], 'readwrite')
      tx.objectStore(CLIPS_STORE).delete(KEY)
      tx.objectStore(SESSION_STORE).delete(KEY)
      tx.oncomplete = resolve
      tx.onerror = resolve
      tx.onabort = resolve
    })
    return true
  } catch {
    return false
  }
}
