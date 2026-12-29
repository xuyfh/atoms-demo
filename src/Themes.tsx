import { type CSSProperties, useMemo, useState } from 'react'
import { Check, Palette, Plus, Search, X } from 'lucide-react'
import type { AppFile } from './model'
import { customTheme, featured, palette, themeSource, type Theme } from './theme'
import './themes.css'

function Thumbnail({ theme, selected }: { theme: Theme; selected?: boolean }) {
  const { ink, onAccent, soft } = palette(theme)
  const colors = [theme.accent, ink, soft, theme.paper]
  const style = {
    '--thumb-paper': theme.paper,
    '--thumb-ink': ink,
    '--thumb-accent': theme.accent,
    '--thumb-contrast': onAccent,
  } as CSSProperties
  return (
    <>
      <span className={`theme-image theme-${theme.id}`} style={style} aria-hidden="true">
        <span className="theme-art" />
        <span className="theme-nav">
          <b>✦</b>
          <i />
          <i />
          <i />
        </span>
        <span className="theme-title">
          {featured.find((item) => theme.id === item.id)?.title ?? 'Your collection'}
        </span>
        <span className="theme-more">Explore ↗</span>
        {selected && (
          <span className="theme-check">
            <Check />
          </span>
        )}
      </span>
      <span className="theme-caption">
        {theme.name}
        <span className="theme-colors" aria-hidden="true">
          {colors.map((color, index) => (
            <i key={index} style={{ background: color }} />
          ))}
        </span>
      </span>
    </>
  )
}

type Props = {
  file: AppFile
  close: () => void
  apply: (html: string, summary: string) => void
  preview: (html: string | null) => void
}

export function Themes({ file, close, apply, preview }: Props) {
  const [query, setQuery] = useState('')
  // undefined = no pending change, null = previewing removal.
  const [draft, setDraft] = useState<Theme | null>()
  const { saved, render } = useMemo(() => themeSource(file.html), [file.html])
  const search = query.trim().toLowerCase()
  const results = featured.filter((item) =>
    [item.name, item.tags, item.title, item.id].join(' ').toLowerCase().includes(search),
  )
  const custom = draft?.id === 'custom' ? draft : undefined

  function choose(next?: Theme | null) {
    setDraft(next)
    preview(next === undefined ? null : render(next))
  }
  function exit() {
    preview(null)
    close()
  }
  function save() {
    if (draft === undefined) return
    const html = render(draft)
    choose()
    if (html !== file.html) apply(html, draft ? `应用「${draft.name}」主题` : '移除主题，恢复原始配色')
  }
  function create() {
    choose(customTheme(draft ?? saved ?? featured[1]))
  }

  return (
    <section
      className="themes"
      aria-label="主题"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        if (draft !== undefined) choose()
        else if (query) setQuery('')
        else exit()
      }}
    >
      <div className="theme-heading">
        <h2>主题</h2>
        <button onClick={exit}>退出</button>
      </div>
      <div className="theme-search">
        <Search />
        <input
          placeholder="搜索主题"
          aria-label="搜索主题"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query && (
          <button aria-label="清除搜索" onClick={() => setQuery('')}>
            <X />
          </button>
        )}
      </div>
      <div className="theme-scroll">
        {!search && (
          <>
            <div className="theme-section">
              <h3>当前主题</h3>
              {saved && <button onClick={() => choose(null)}>移除主题</button>}
              <button
                className="theme-add"
                aria-label="新建自定义主题"
                title="新建自定义主题"
                onClick={create}
              >
                <Plus />
              </button>
            </div>
            <div className="theme-grid">
              <button
                className="theme-card"
                onClick={create}
                aria-label={saved && `自定义当前主题 · ${saved.name}`}
                title={saved ? '基于当前主题自定义' : '新建自定义主题'}
              >
                {saved ? (
                  <Thumbnail theme={saved} />
                ) : (
                  <>
                    <span className="theme-empty">
                      <Palette />
                      尚未应用任何主题
                    </span>
                    <span className="theme-caption">创建或应用主题</span>
                  </>
                )}
              </button>
              {custom && (
                <div className="theme-editor">
                  <h3>自定义主题</h3>
                  {(
                    [
                      ['accent', '主色'],
                      ['paper', '背景色'],
                    ] as const
                  ).map(([key, name]) => (
                    <label key={key}>
                      <input
                        type="color"
                        value={custom[key]}
                        aria-label={name}
                        onChange={(e) => choose({ ...custom, [key]: e.target.value })}
                      />
                      {name}
                      <span>{custom[key]}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
        <div className="theme-section">
          <h3>{search ? '搜索结果' : '精选主题'}</h3>
        </div>
        <div className="theme-grid">
          {results.map((theme) => {
            const selected = (draft === undefined ? saved : draft)?.id === theme.id
            return (
              <button
                key={theme.id}
                aria-pressed={selected}
                className="theme-card"
                onClick={() => choose(theme.id === saved?.id ? undefined : theme)}
              >
                <Thumbnail theme={theme} selected={selected} />
              </button>
            )
          })}
        </div>
        {!results.length && <p className="theme-none">没有找到匹配的主题</p>}
      </div>
      {draft !== undefined && (
        <div className="theme-actions">
          <span aria-live="polite">预览 · {draft?.name ?? '原始配色'}</span>
          <button onClick={() => choose()}>取消</button>
          <button className="theme-save" onClick={save}>
            {draft ? '应用主题' : '确认移除'}
          </button>
        </div>
      )}
    </section>
  )
}
