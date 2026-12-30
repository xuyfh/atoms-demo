import template from './panorama-hd-page.html?raw'
import background from './panorama-hd-background.png?inline'
import boxes from './panorama-hd-boxes.webp?inline'
import lids from './panorama-hd-lids.webp?inline'
import prizes from './panorama-hd-prizes.webp?inline'

export const panoramaHdPage = template
  .replace('{{image-1}}', background)
  .replace('{{image-2}}', boxes)
  .replace('{{image-3}}', lids)
  .replace('{{image-4}}', prizes)
