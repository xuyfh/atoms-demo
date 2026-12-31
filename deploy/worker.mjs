import { deskApi } from '../server/desk.mjs'
import gateway from './desk-gateway.html'
import { hostedApi } from '../server/hosted.mjs'
import studio from '../dist/client/index.html'
import viewer from '../dist/client/view.html'

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    if (pathname.startsWith('/api/cloud/')) return hostedApi(request, env)
    if (pathname.startsWith('/api/desk/') || pathname.startsWith('/api/apps/')) return deskApi(request, env)
    if (pathname === '/api/config')
      return Response.json(
        { available: false, codex: false, team: false, models: [], desk: true },
        { headers: { 'Cache-Control': 'no-store' } },
      )
    if (pathname === '/desk-gateway')
      return new Response(gateway, {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'strict-origin',
          'Content-Security-Policy':
            "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors http://127.0.0.1:4198; base-uri 'none'; form-action 'none'",
        },
      })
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
