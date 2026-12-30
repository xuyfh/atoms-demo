import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Preview } from './Preview'
import { viewerContent } from './publish'
import './view.css'

type Page = { html: string; id: string; local: boolean }

function Viewer() {
  const [page, setPage] = useState<Page>()
  const [warning, warn] = useState('')
  const [failure, fail] = useState('')
  useEffect(() => {
    const fragment = location.hash.slice(1)
    async function load() {
      const { html, local } = await viewerContent(fragment)
      // Derive the visitor's storage namespace from the content, never a supplied file ID.
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(html))
      const id =
        (local ? 'preview:' : 'shared:') +
        Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')
      setPage({ html, id, local })
    }
    load().catch((err) => fail(err instanceof Error ? err.message : '无法打开作品，请重新获取链接。'))
    const reload = () => location.reload()
    window.addEventListener('hashchange', reload)
    return () => window.removeEventListener('hashchange', reload)
  }, [])
  return (
    <main>
      <nav>
        <a href="./" target="_blank" rel="noopener noreferrer">
          <img src="./mark.svg" alt="" />
          Forma
        </a>
        <span>{page?.local ? '本机预览' : '用户分享的作品'}</span>
        <small>{page?.local ? '此地址仅供本机临时预览' : '数据仅保存在此浏览器'}</small>
      </nav>
      {warning && <aside role="alert">{warning}</aside>}
      {page ? (
        <Preview file={page} warn={warn} />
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
