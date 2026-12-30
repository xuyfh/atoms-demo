import { useEffect, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Database,
  Eye,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Table2,
  Trash2,
  X,
} from 'lucide-react'
import { cloud, CloudError, explain, type Role } from './cloud-api'
import './cloud-data.css'

type Collection = { id: string; name: string; count: number; version: number; updated: number }
type Item = { id: string; value: Record<string, unknown>; version: number; updated: number; author: string }
type Page = { collection: Collection; records: Item[]; more: number | null }
type Props = {
  projectId: string
  role: Role
  epoch: number
  bind?: (collection: Pick<Collection, 'id' | 'name'>) => void
}
type Draft =
  | { kind: 'create' }
  | { kind: 'rename' | 'drop'; target: Collection }
  | { kind: 'insert'; target: Collection }
  | { kind: 'read' | 'edit' | 'delete'; target: Collection; row: Item }

const titles = {
  create: '新建集合',
  rename: '重命名集合',
  drop: '删除集合',
  insert: '添加记录',
  edit: '编辑记录',
  read: '查看记录',
  delete: '删除记录',
}
const times = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

function DataEdit({
  draft,
  role,
  path,
  close,
  done,
  latest,
  removed,
}: {
  draft: Draft
  role: Props['role']
  path: string
  close: () => void
  done: (id?: string) => void
  latest?: Page
  removed: boolean
}) {
  const row = 'row' in draft ? draft.row : null
  const target = 'target' in draft ? draft.target : null
  const { kind } = draft
  const naming = kind === 'create' || kind === 'rename'
  const removing = kind === 'drop' || kind === 'delete'
  const [value, setValue] = useState(() =>
    naming ? (target?.name ?? '') : row ? JSON.stringify(row.value, null, 2) : '',
  )
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const allowed = role !== 'viewer' && (kind !== 'drop' || role === 'owner')
  const live = latest?.collection.id === target?.id ? latest : undefined
  const visible = live?.records.find((entry) => entry.id === row?.id)
  const [outsidePage, setOutsidePage] = useState<Item | null>()
  // A remote edit can move a record off the filtered page. A missing row in
  // that list alone doesn't mean it was deleted.
  useEffect(() => {
    if (!live || !row || visible) return
    let relevant = true
    cloud<{ record: Item }>(path + '/' + live.collection.id + '/' + row.id)
      .then(({ record }) => {
        if (relevant) setOutsidePage(record)
      })
      .catch((err) => {
        if (!relevant) return
        if (err instanceof CloudError && err.status === 404) setOutsidePage(null)
        else setError(explain(err))
      })
    return () => {
      relevant = false
    }
  }, [live, row, visible, path])
  const current = visible ?? outsidePage
  const stale = row
    ? current === null || (current && row.version !== current.version)
    : (kind === 'rename' || kind === 'drop') && live && target?.version !== live.collection.version
  async function save(copy = false) {
    if (saving || !allowed || kind === 'read') return
    setSaving(true)
    setError('')
    const collectionPath = path + '/' + target?.id
    try {
      if (naming) {
        const { collection } = await cloud<{ collection: Collection }>(
          target ? collectionPath : path,
          target ? 'PATCH' : 'POST',
          { name: value.trim(), version: target?.version },
        )
        done(collection.id)
      } else if (removing) {
        if (!target) return
        await cloud(row ? collectionPath + '/' + row.id : collectionPath, 'DELETE', {
          version: row?.version ?? target.version,
        })
        done(row ? target.id : undefined)
      } else {
        let parsed: unknown
        try {
          parsed = JSON.parse(value, (_, item) => {
            if (typeof item === 'number' && !Number.isFinite(item)) throw Error()
            return item
          })
        } catch {
          throw Error('请检查 JSON 格式和数字范围，键名和文字需要使用双引号。')
        }
        if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object')
          throw Error('请填写一个 JSON 对象。')
        if (row && !copy)
          await cloud(collectionPath + '/' + row.id, 'PATCH', { value: parsed, version: row.version })
        else await cloud(collectionPath, 'POST', { value: parsed })
        done(target?.id)
      }
    } catch (err) {
      setError(explain(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fdb-editor" role="region" aria-label={titles[kind]}>
      <div className="fdb-line">
        <strong>{titles[kind]}</strong>
        <button className="fdb-icon" aria-label="关闭编辑区" disabled={saving} onClick={close}>
          <X />
        </button>
      </div>
      {target && (
        <small>
          {target.name}
          {row && ' · ' + row.author + ' · v' + row.version}
        </small>
      )}
      {row && <code>{row.id}</code>}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!stale && !removed) void save()
        }}
      >
        {removing ? (
          <p>
            {row ? '确定删除这条记录吗？' : '确定删除这个集合及其中的 ' + target?.count + ' 条记录吗？'}{' '}
            删除后无法恢复。
          </p>
        ) : naming ? (
          <label>
            集合名称
            <input
              required
              maxLength={64}
              autoFocus
              value={value}
              placeholder="例如 抽奖记录"
              disabled={saving}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
        ) : (
          <label>
            记录内容
            <textarea
              required
              spellCheck={false}
              autoFocus
              readOnly={kind === 'read' || saving}
              value={value}
              placeholder={'{\n  "奖品": "雪屋水晶球",\n  "数量": 1\n}'}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
        )}
        {row && removing && <pre>{JSON.stringify(row.value, null, 2)}</pre>}
        {!naming && !removing && kind !== 'read' && <small>每条记录为一个 JSON 对象，最多 64 KiB。</small>}
        {stale && !removed && (
          <p role="status">
            {current === null ? '这条记录已被删除。' : '这项数据已更新。请核对最新内容，然后重新打开编辑区。'}
          </p>
        )}
        {stale && current && <pre>{JSON.stringify(current.value, null, 2)}</pre>}
        {removed && <p role="status">这个集合已被删除。请复制需要保留的内容后返回。</p>}
        {kind !== 'read' && !allowed && <p role="alert">你的权限已变更，无法保存。</p>}
        {error && <p role="alert">{error}</p>}
        <div className="fdb-actions">
          <button type="button" onClick={close} disabled={saving}>
            {kind === 'read' ? '返回列表' : '取消'}
          </button>
          {kind === 'edit' && allowed && !removed && stale && (
            <button type="button" disabled={saving} onClick={() => void save(true)}>
              另存为新记录
            </button>
          )}
          {allowed && kind !== 'read' && (
            <button
              className={removing ? 'fdb-danger' : 'fdb-blue'}
              type="submit"
              disabled={saving || !!stale || removed || (!removing && !value.trim())}
            >
              {saving
                ? '处理中…'
                : removing
                  ? '确认删除'
                  : kind === 'create'
                    ? '创建集合'
                    : kind === 'rename'
                      ? '保存名称'
                      : '保存记录'}
            </button>
          )}
        </div>
      </form>
    </div>
  )
}

export function CloudData(props: Props) {
  return <DataPanel key={props.projectId} {...props} />
}

function DataPanel({ projectId, role, epoch, bind }: Props) {
  const path = '/projects/' + encodeURIComponent(projectId) + '/data'
  const canEdit = role !== 'viewer'
  const [draft, edit] = useState<Draft>()
  const [collections, setCollections] = useState<Collection[]>([])
  const [selected, select] = useState<string>()
  const [query, setQuery] = useState('')
  const [filter, filterBy] = useState('')
  const [history, paginate] = useState<number[]>([])
  const [refresh, reload] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [page, setPage] = useState<Page>()
  const cursor = history.at(-1)
  const collection = collections.find((c) => c.id === selected)
  const rows = page?.collection.id === selected ? page : undefined
  function reset(id?: string) {
    setQuery('')
    filterBy('')
    paginate([])
    select(id)
    setPage(undefined)
  }
  useEffect(() => {
    const q = query.trim()
    if (filter === q) return
    const timer = setTimeout(() => {
      filterBy(q)
      paginate([])
    }, 220)
    return () => clearTimeout(timer)
  }, [query, filter])

  // Refresh list and page together. Keep the editor's original version even
  // when a remote update replaces the row being edited.
  useEffect(() => {
    let relevant = true
    setLoading(true)
    async function load() {
      const { collections: list } = await cloud<{ collections: Collection[] }>(path)
      if (!relevant) return
      const active = list.find((c) => c.id === selected) ?? list[0]
      const changing = selected !== active?.id
      if (changing) {
        reset(active?.id)
        setCollections(list)
        setError('')
        return
      }
      const result = active
        ? await cloud<Page>(path + '/' + active.id + '/query', 'POST', { q: filter, cursor })
        : undefined
      if (!relevant) return
      setError('')
      if (cursor && result && !result.records.length) {
        paginate((previous) => previous.slice(0, -1))
      }
      setCollections(list)
      setPage(result)
    }
    void load()
      .catch((err) => {
        if (!relevant) return
        setError(explain(err))
        setPage(undefined)
        setCollections([])
      })
      .finally(() => {
        if (relevant) setLoading(false)
      })
    return () => {
      relevant = false
    }
  }, [path, epoch, role, refresh, selected, filter, cursor])

  return (
    <section className="cloud-data" aria-label="项目数据库">
      <div className="fdb-line">
        <div className="fdb-heading">
          <Database />
          <strong>项目数据库</strong>
          <span>{canEdit ? '可编辑' : '只读'}</span>
        </div>
        <button
          className="fdb-icon"
          aria-label="刷新数据库"
          title="刷新数据库"
          disabled={loading}
          onClick={() => reload((n) => n + 1)}
        >
          <RefreshCw />
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {draft && (
        <DataEdit
          draft={draft}
          path={path}
          role={role}
          latest={rows}
          removed={!error && 'target' in draft && !collections.some((c) => c.id === draft.target.id)}
          close={() => edit(undefined)}
          done={(id) => {
            edit(undefined)
            reset(id)
            reload((n) => n + 1)
          }}
        />
      )}
      <div hidden={!!draft}>
        {collections.length > 0 ? (
          <div className="fdb-line fdb-pick">
            <label>
              <Table2 />
              <select aria-label="选择集合" value={selected ?? ''} onChange={(e) => reset(e.target.value)}>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}（{c.count}）
                  </option>
                ))}
              </select>
            </label>
            {collection && canEdit && (
              <>
                <button
                  className="fdb-icon"
                  aria-label="重命名集合"
                  title="重命名集合"
                  onClick={() => edit({ kind: 'rename', target: collection })}
                >
                  <Pencil />
                </button>
                {role === 'owner' && (
                  <button
                    className="fdb-icon"
                    aria-label="删除集合"
                    title="删除集合"
                    onClick={() => edit({ kind: 'drop', target: collection })}
                  >
                    <Trash2 />
                  </button>
                )}
                <button onClick={() => edit({ kind: 'create' })}>
                  <Plus />
                  新建集合
                </button>
              </>
            )}
          </div>
        ) : (
          !error && (
            <div className="fdb-blank">
              <Table2 />
              {loading ? (
                <p>正在读取集合…</p>
              ) : (
                <>
                  <strong>还没有数据集合</strong>
                  <p>
                    {canEdit
                      ? '创建集合后，项目成员即可查看最新记录。'
                      : '项目成员创建集合后，记录会显示在这里。'}
                  </p>
                  {canEdit && (
                    <button className="fdb-blue" onClick={() => edit({ kind: 'create' })}>
                      <Plus />
                      新建集合
                    </button>
                  )}
                </>
              )}
            </div>
          )
        )}
        {collection && (
          <>
            <div className="fdb-line fdb-search">
              <label>
                <Search />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索字段或值"
                  maxLength={256}
                  aria-label="搜索记录"
                />
              </label>
              {canEdit && (
                <button className="fdb-blue" onClick={() => edit({ kind: 'insert', target: collection })}>
                  <Plus />
                  添加记录
                </button>
              )}
            </div>
            <div className="fdb-rows" aria-busy={loading}>
              {rows?.records.map((row) => (
                <div className="fdb-record" key={row.id}>
                  <button
                    className="fdb-open"
                    aria-label={'查看记录 ' + row.id}
                    onClick={() => edit({ kind: 'read', target: collection, row })}
                  >
                    <code>{JSON.stringify(row.value).slice(0, 500)}</code>
                    <small>
                      {row.author} · {times.format(row.updated)} · v{row.version}
                    </small>
                  </button>
                  {canEdit ? (
                    <>
                      <button
                        className="fdb-icon"
                        title="编辑记录"
                        aria-label="编辑记录"
                        onClick={() => edit({ kind: 'edit', target: collection, row })}
                      >
                        <Pencil />
                      </button>
                      <button
                        className="fdb-icon"
                        title="删除记录"
                        aria-label="删除记录"
                        onClick={() => edit({ kind: 'delete', target: collection, row })}
                      >
                        <Trash2 />
                      </button>
                    </>
                  ) : (
                    <button
                      className="fdb-icon"
                      title="查看记录"
                      aria-label="查看记录"
                      onClick={() => edit({ kind: 'read', target: collection, row })}
                    >
                      <Eye />
                    </button>
                  )}
                </div>
              ))}
              {!rows?.records.length && (
                <div className="fdb-blank">
                  {loading ? '正在读取记录…' : filter ? '找不到匹配的记录' : '集合里还没有记录'}
                </div>
              )}
            </div>
            <div className="fdb-pages">
              <small>
                {filter ? '当前页 ' + (rows?.records.length ?? 0) + ' 条' : '共 ' + collection.count + ' 条'}
              </small>
              <button
                className="fdb-icon"
                aria-label="上一页"
                disabled={!history.length || loading}
                onClick={() => paginate((h) => h.slice(0, -1))}
              >
                <ChevronLeft />
              </button>
              <span>{history.length + 1}</span>
              <button
                className="fdb-icon"
                aria-label="下一页"
                disabled={!rows?.more || loading}
                onClick={() => {
                  const more = rows?.more
                  if (more) paginate((h) => [...h, more])
                }}
              >
                <ChevronRight />
              </button>
            </div>
            {bind && (
              <div className="fdb-bind">
                <button onClick={() => bind({ id: collection.id, name: collection.name })}>
                  <Link2 />
                  绑定到预览
                </button>
                <small>
                  仅在私有预览中，通过 <code>window.formaData.rows</code> 读取最新 25
                  条记录的只读副本。记录变化后会刷新预览，数据不会随网页发布。
                </small>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}
