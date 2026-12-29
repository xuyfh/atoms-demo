import template from './layered-page.html?raw'
import review from './layered-review.html?raw'
import background from './layer-background.webp?inline'
import props from './layer-props.webp?inline'
import prizes from './layer-prizes.webp?inline'

// Use the original encoded bytes in both the game and the team recording.
function assemble(page: string) {
  return page.replace('{{image-1}}', background).replace('{{image-2}}', props).replace('{{image-3}}', prizes)
}
export const layeredPage = assemble(template)
export const reviewedPage = assemble(review)
