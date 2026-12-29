import template from './snow-page.html?raw'
import village from './snow-village.webp?inline'

// Restore the original team response byte for byte, using one copy of the
// image shared with the step recording. No editor changes are applied.
export const snowPage = template.replace('{{image-1}}', village)
