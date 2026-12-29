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
  for (const v of p.versions) for (const file of v.files) localStorage.removeItem(dataKey(file.id))
}
const dataKey = (id: string) => 'forma:sandbox:' + id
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
export function appState(id: string) {
  return decodeState(localStorage.getItem(dataKey(id)))
}
export function saveState(id: string, data: Record<string, string>) {
  const json = JSON.stringify(data)
  if (json.length > 512 * 1024) throw Error('应用数据达到 512 KB 上限，请清理部分内容。')
  localStorage.setItem(dataKey(id), json)
}

// Frames have isolated, synchronous storage. Persist only the key they changed,
// so a stale frame never overwrites unrelated keys added in another tab.
type Change = [] | [key: string] | [key: string, value: string]

export async function applyStorageChange(id: string, change: unknown) {
  if (!Array.isArray(change) || change.length > 2 || [...change].some((v) => typeof v !== 'string')) return
  const update = () => {
    if (!change.length) return saveState(id, {})
    const values = new Map(Object.entries(appState(id)))
    if (change.length === 1) values.delete(change[0])
    else values.set(change[0], change[1])
    saveState(id, Object.fromEntries(values))
  }
  if (navigator.locks) await navigator.locks.request(dataKey(id), update)
  else update()
}

// Only forward other tabs' deltas. A full snapshot could erase a synchronous
// write still waiting for its turn in the parent window's storage queue.
export function watchState(id: string, notify: (change: Change) => void) {
  function refresh(event: StorageEvent) {
    if (event.storageArea !== localStorage || (event.key !== null && event.key !== dataKey(id))) return
    if (event.newValue === null) return notify([])
    let before, after
    try {
      before = decodeState(event.oldValue)
      after = decodeState(event.newValue)
    } catch {
      return
    }
    for (const key of Object.keys(before)) if (!Object.hasOwn(after, key)) notify([key])
    for (const [key, value] of Object.entries(after)) if (before[key] !== value) notify([key, value])
  }
  window.addEventListener('storage', refresh)
  return () => window.removeEventListener('storage', refresh)
}
export function inheritState(from: string, to: string) {
  const state = appState(from)
  if (Object.keys(state).length) saveState(to, state)
}
