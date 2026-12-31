import { defineConfig } from 'vite'
import { sceneAssets } from './server/scene-assets.mjs'
import { standaloneFusion } from './server/standalone-react.mjs'
import { handleApi } from './server/api.mjs'

export default defineConfig({
  base: './',
  build: { rollupOptions: { input: ['index.html', 'view.html'] } },
  plugins: [
    sceneAssets(),
    standaloneFusion(),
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
