import { MAX_HTML, PAGE_LIMIT_LABEL } from './limits.mjs'

// Keep the original binary payloads in this tab. Use fragment references so
// markup and CSS still contain URLs while the model edits the surrounding text.
export function prepareGuestPage(html) {
  const assets = []
  const pattern = /data:image\/(?:png|webp|avif|jpeg|gif|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}/gi
  let prefix = '#forma-asset-'
  while (html?.includes(prefix)) prefix += 'x'
  const source = html?.replace(pattern, (value) => {
    assets.push(value)
    return prefix + assets.length + '-end'
  })
  return {
    source,
    restore(page) {
      if (typeof page !== 'string') throw Error('没有收到完整网页，请重试。')
      if (!assets.length) return page
      let size = new TextEncoder().encode(page).length
      const slots = new RegExp(prefix + '(\\d+)-end', 'g')
      return page.replace(slots, (marker, id) => {
        const value = assets[Number(id) - 1]
        if (!value) throw Error('上一版素材引用无效，原作品已保留。')
        size += value.length - marker.length
        if (size > MAX_HTML) throw Error('恢复原图后会超过 ' + PAGE_LIMIT_LABEL + '，请减少素材后重试。')
        return value
      })
    },
  }
}
