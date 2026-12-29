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
export function appState(id: string): Record<string, string> {
  const text = localStorage.getItem(dataKey(id))
  return text ? JSON.parse(text) : {}
}
export function saveState(id: string, data: Record<string, string>) {
  const json = JSON.stringify(data)
  if (json.length > 512 * 1024) throw Error('应用数据达到 512 KB 上限，请清理部分内容。')
  localStorage.setItem(dataKey(id), json)
}
export function inheritState(from: string, to: string) {
  const state = appState(from)
  if (Object.keys(state).length) saveState(to, state)
}
