import template from './panorama-page.html?raw'
import background from './panorama-background.webp?inline'
import boxes from './panorama-boxes.webp?inline'
import lids from './panorama-lids.webp?inline'
import prizes from './panorama-prizes.webp?inline'

export const panoramaPage = template
  .replace('{{image-1}}', background)
  .replace('{{image-2}}', boxes)
  .replace('{{image-3}}', lids)
  .replace('{{image-4}}', prizes)
