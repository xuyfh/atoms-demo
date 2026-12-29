import template from './unbox-page.html?raw'
import background from './unbox-background.webp?inline'
import boxes from './unbox-boxes.webp?inline'
import lids from './unbox-lids.webp?inline'
import prizes from './unbox-prizes.webp?inline'

// Use the original encoded bytes in both the game and the team recording.
export const unboxPage = template
  .replace('{{image-1}}', background)
  .replace('{{image-2}}', boxes)
  .replace('{{image-3}}', lids)
  .replace('{{image-4}}', prizes)
