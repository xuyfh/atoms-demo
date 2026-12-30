import { guestApi } from '../server/guest.mjs'
import { hostedApi } from '../server/hosted.mjs'
import studio from '../dist/client/index.html'
import viewer from '../dist/client/view.html'

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    if (pathname.startsWith('/api/cloud/')) return hostedApi(request, env)
    if (pathname === '/api/config' || pathname === '/api/generate') return guestApi(request, env)
    if (pathname.startsWith('/api/')) return new Response(null, { status: 404 })
    if (pathname === '/' || pathname === '/index.html' || pathname === '/view.html' || pathname === '/view') {
      return new Response(pathname.startsWith('/view') ? viewer : studio, {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
          'Referrer-Policy': 'no-referrer',
        },
      })
    }
    return env.ASSETS?.fetch(request) ?? new Response(null, { status: 404 })
  },
}
