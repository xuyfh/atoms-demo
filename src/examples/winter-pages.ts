import template from './winter-game.html?raw'
import sky from './winter-sky.avif?inline'
import original from './winter-page.html?raw'

export const winterPages = {
  'winter-1': original,
  'winter-2': template.replace('{{WINTER_SKY}}', sky),
}
