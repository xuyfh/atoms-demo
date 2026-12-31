import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Preview } from './Preview'
import { cloud } from './cloud-api'
import { viewerContent } from './publish'
import { quickPage, sceneFor } from './scenes'
import { digest } from './digest'
import { openApp } from './app-backend'
import type { PreviewUpgrade } from './original'
import './view.css'

type Page = { html: string; id: string; local: boolean; upgrade?: PreviewUpgrade; backend?: string }

function Viewer() {
  const [page, setPage] = useState<Page>()
  const [warning, warn] = useState('')
  const [failure, fail] = useState('')
  useEffect(() => {
    const fragment = location.hash.slice(1)
    async function load() {
      if (fragment.startsWith('app=1.')) {
        const page = await openApp(fragment.slice(6))
        document.title = '云端共享应用 · Forma'
        return setPage(page)
      }
      const site = new URLSearchParams(location.search).get('site') === '1'
      if (site || /^live=[a-f0-9-]{36}$/.test(fragment)) {
        const { html, name } = await cloud<{ html: string; name: string }>(
          site ? '/site' : '/live/' + fragment.slice(5),
        )
        document.title = name
        return setPage({
          html,
          id: 'site:' + (site ? location.hostname + ':' + (await digest(html)) : fragment),
          local: false,
        })
      }
      const scene = fragment.startsWith('sample=1.') && sceneFor(fragment.slice('sample=1.'.length))
      if (scene) return setPage(await quickPage(scene))
      const { html, local } = await viewerContent(fragment)
      // Derive the visitor's storage namespace from the content, never a supplied file ID.
      const id = (local ? 'preview:' : 'shared:') + (await digest(html))
      setPage({ html, id, local })
    }
    load().catch((err) => fail(err instanceof Error ? err.message : '无法打开作品，请重新获取链接。'))
    const reload = () => location.reload()
    window.addEventListener('hashchange', reload)
    return () => window.removeEventListener('hashchange', reload)
  }, [])
  return (
    <main>
      {new URLSearchParams(location.search).get('site') !== '1' && (
        <nav>
          <a href="./" target="_blank" rel="noopener noreferrer">
            <img src="./mark.svg" alt="" />
            Forma
          </a>
          <span>{page?.local ? '本机预览' : '用户分享的作品'}</span>
          <small>
            {page?.backend
              ? '云端共享 · 持链接者可见'
              : page?.local
                ? '此地址仅供本机临时预览'
                : '数据仅保存在此浏览器'}
          </small>
        </nav>
      )}
      {warning && <aside role="alert">{warning}</aside>}
      {page ? (
        <Preview file={page} warn={warn} upgrade={page.upgrade} />
      ) : (
        <section role={failure ? 'alert' : 'status'}>
          <img src="./mark.svg" alt="" />
          {failure ? (
            <>
              <h1>无法打开作品</h1>
              <p>{failure}</p>
              <a href="./">打开 Forma</a>
            </>
          ) : (
            '正在打开作品…'
          )}
        </section>
      )}
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<Viewer />)
