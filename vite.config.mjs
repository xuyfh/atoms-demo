import { defineConfig } from 'vite'
import { sceneAssets } from './server/scene-assets.mjs'
import { handleApi } from './server/api.mjs'

export default defineConfig({
  base: './',
  build: { rollupOptions: { input: ['index.html', 'view.html'] } },
  plugins: [
    sceneAssets(),
    {
      name: 'forma-api',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (!req.url.startsWith('/api/')) return next()
          handleApi(req, res)
            .then((handled) => {
              if (!handled) next()
            })
            .catch(next)
        })
      },
    },
  ],
})
