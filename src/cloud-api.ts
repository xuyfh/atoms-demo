export type Role = 'owner' | 'editor' | 'viewer'
export type Person = { id: string; name: string }
export type SharedProject = { id: string; name: string; version: number; role: Role; updated: number }
export class CloudError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}
export async function cloud<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch('/api/cloud' + path, {
    method,
    mode: 'same-origin',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    ...(method === 'GET'
      ? {}
      : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) }),
    signal: AbortSignal.timeout(45000),
  }).catch(() => {
    throw new CloudError('暂时无法连接协作服务，请检查网络后重试。', 0)
  })
  const payload = await res.json().catch(() => null)
  if (!res.ok || !payload) throw new CloudError(payload?.error || '此站点未启用协作服务。', res.status)
  return payload as T
}
export const explain = (e: unknown) => (e instanceof Error ? e.message : '请求失败，请重试。')
export const roleLabels = { owner: '所有者', editor: '编辑者', viewer: '查看者' }
