import { defineConfig } from 'vite'
import { handleApi } from './server/api.mjs'

export default defineConfig({
  base: './',
  plugins: [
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
