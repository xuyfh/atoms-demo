import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

// Derive the lightweight poster, asset fingerprints and storage identity from
// the recorded files in the same build. The PNG itself is emitted only once.
const scenes = ['panorama-hd', 'winter-fast']
const manifest = 'virtual:forma-scenes'
const prefix = 'virtual:forma-poster/'
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const uri = (type, bytes) => 'data:image/' + type + ';base64,' + bytes.toString('base64')
export function sceneAssets() {
  return {
    name: 'forma-scene-assets',
    resolveId(id) {
      if (id === manifest || scenes.some((key) => id === prefix + key)) return '\0' + id
    },
    async load(id) {
      const get = (file) => {
        const path = fileURLToPath(new URL('../src/examples/' + file, import.meta.url))
        this.addWatchFile(path)
        return readFile(path)
      }
      if (id === '\0' + manifest) {
        const imports = [],
          rows = []
        for (const [index, key] of scenes.entries()) {
          const paths = ['background.png', 'boxes.webp', 'lids.webp', 'prizes.webp'].map(
            (file) => key + '-' + file,
          )
          const [background, ...sprites] = await Promise.all(paths.map(get))
          const images = [uri('png', background), ...sprites.map((buf) => uri('webp', buf))]
          const template = (await get(key + '-page.html')).toString('utf8')
          const html = template.replace(/\{\{image-(\d+)\}\}/g, (_, n) => images[n - 1])
          const { width, height } = await sharp(background).metadata()
          const info = {
            key: key + '-1',
            digest: sha(html),
            size: html.length,
            width,
            height,
            sha256: sha(background),
            bytes: background.length,
            assets: images.map((src) => ({ length: src.length, digest: sha(src) })),
          }
          imports.push('import url' + index + " from '/src/examples/" + paths[0] + "?url'")
          rows.push(
            '{...' +
              JSON.stringify(info) +
              ',url:url' +
              index +
              ",layers:()=>import('" +
              prefix +
              key +
              "')}",
          )
        }
        return imports.join('\n') + '\nexport default [' + rows.join(',') + ']'
      }
      if (id.startsWith('\0' + prefix)) {
        const key = id.slice(prefix.length + 1)
        if (!scenes.includes(key)) return
        const png = await get(key + '-background.png')
        const low = await sharp(png)
          .resize({ width: 1024, withoutEnlargement: true })
          .webp({ quality: 76 })
          .toBuffer()
        const path = '/src/examples/' + key + '-'
        return [
          "export {default as template} from '" + path + "page.html?raw'",
          ...['boxes', 'lids', 'prizes'].map(
            (name) => 'import ' + name + " from '" + path + name + ".webp?inline'",
          ),
          'export const sprites=[boxes,lids,prizes]',
          'export const poster=' + JSON.stringify(uri('webp', low)),
        ].join('\n')
      }
    },
  }
}
