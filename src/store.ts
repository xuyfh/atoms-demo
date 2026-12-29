import type { Project } from './model'

const dbName = 'forma-studio-v1'
const table = 'projects'
let connection: Promise<IDBDatabase> | undefined

function open() {
  return (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(dbName, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(table, { keyPath: 'id' })
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
  }))
}
async function db<T>(access: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const conn = await open()
  return new Promise<T>((resolve, reject) => {
    const tx = conn.transaction(table, access)
    const req = run(tx.objectStore(table))
    tx.oncomplete = () => resolve(req.result)
    tx.onabort = () => reject(tx.error)
  })
}
export const loadProjects = () => db<Project[]>('readonly', (s) => s.getAll())
export const saveProject = (p: Project) => db('readwrite', (s) => s.put(p))
export async function removeProject(p: Project) {
  await db('readwrite', (s) => s.delete(p.id))
  localStorage.removeItem('forma:notes:' + p.id)
  for (const v of p.versions) for (const file of v.files) clearState(file.id)
}
// Old workspaces and newly inherited versions have an immutable starting
// snapshot. Write each live key separately: tabs can have different cached
// snapshots even while serializing their read/modify/write with Web Locks.
const dataKey = (id: string) => 'forma:sandbox:' + id
const entryPrefix = (id: string) => 'forma:sandbox-entry:' + JSON.stringify(id) + ':'
function decodeState(text: string | null): Record<string, string> {
  if (!text) return {}
  const data: unknown = JSON.parse(text)
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    Object.values(data).some((value) => typeof value !== 'string')
  )
    throw Error('无法读取应用数据。')
  return data as Record<string, string>
}
function decodeEntry(text: string | null) {
  const value: unknown = text === null ? null : JSON.parse(text)
  if (value !== null && typeof value !== 'string') throw Error('无法读取应用数据。')
  return value
}
function clearState(id: string) {
  localStorage.removeItem(dataKey(id))
  const prefix = entryPrefix(id)
  for (const key of Object.keys(localStorage)) if (key.startsWith(prefix)) localStorage.removeItem(key)
}
export function appState(id: string) {
  const state = new Map(Object.entries(decodeState(localStorage.getItem(dataKey(id)))))
  const prefix = entryPrefix(id)
  for (const entry of Object.keys(localStorage)) {
    if (!entry.startsWith(prefix)) continue
    const key = entry.slice(prefix.length)
    const value = decodeEntry(localStorage.getItem(entry))
    if (value === null) state.delete(key)
    else state.set(key, value)
  }
  return Object.fromEntries(state)
}
function serialize(data: Record<string, string>) {
  const json = JSON.stringify(data)
  if (json.length > 512 * 1024) throw Error('应用数据达到 512 KB 上限，请清理部分内容。')
  return json
}

type Change = [] | [key: string] | [key: string, value: string]

export function applyStorageChange(id: string, change: unknown) {
  if (!Array.isArray(change) || change.length > 2 || [...change].some((v) => typeof v !== 'string')) return
  if (!change.length) return clearState(id)
  const [key, value] = change
  const entry = entryPrefix(id) + key
  if (change.length === 1) {
    // A deletion must keep hiding a key that lives in the initial snapshot.
    if (Object.hasOwn(decodeState(localStorage.getItem(dataKey(id))), key))
      localStorage.setItem(entry, 'null')
    else localStorage.removeItem(entry)
    return
  }
  serialize({ ...appState(id), [key]: value })
  localStorage.setItem(entry, JSON.stringify(value))
}

export function watchState(id: string, notify: (change: Change) => void) {
  const prefix = entryPrefix(id)
  function refresh(event: StorageEvent) {
    if (event.storageArea !== localStorage) return
    if (event.key === null) return notify([])
    try {
      if (event.key.startsWith(prefix)) {
        const key = event.key.slice(prefix.length)
        const value = decodeEntry(event.newValue)
        notify(value === null ? [key] : [key, value])
      } else if (event.key === dataKey(id)) {
        // A legacy tab may still write the original snapshot. Local overrides win.
        const before = decodeState(event.oldValue),
          after = decodeState(event.newValue)
        for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
          if (localStorage.getItem(prefix + key) !== null) continue
          if (!Object.hasOwn(after, key)) notify([key])
          else if (before[key] !== after[key]) notify([key, after[key]])
        }
      }
    } catch {
      // Ignore malformed storage events from other tabs.
    }
  }
  window.addEventListener('storage', refresh)
  return () => window.removeEventListener('storage', refresh)
}
export function inheritState(from: string, to: string) {
  const state = appState(from)
  if (Object.keys(state).length) localStorage.setItem(dataKey(to), serialize(state))
}
