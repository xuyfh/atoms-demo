import type { AppFile, GeneratedImage, Project } from './model'

// Pair a single matching set only. An edited page can contain several sets
// or hide one of the sheets via search, in which case normal flow is safer.
export function hasBoxPair(images: (GeneratedImage | undefined)[]) {
  const lids = images.filter((image) => image?.layer === 'lids')
  const boxes = images.filter((image) => image?.layer === 'boxes')
  return lids.length === 1 && boxes.length === 1 && lids[0]?.columns === boxes[0]?.columns
}

// The index is local to a single immutable file. Edits always create a new
// file, which must match the original src even if images move or are replaced.
function imageSources(html: string) {
  const template = document.createElement('template')
  template.innerHTML = html
  return Array.from(template.content.querySelectorAll('img[src]'), (img) => img.getAttribute('src')!.trim())
}

export function layerIndex(project: Project, fileId: string) {
  const layers = new Map<string, GeneratedImage>()
  let id: string | undefined = fileId
  // Follow parent file IDs, not the currently selected variant in an older revision.
  // Newer generations take precedence when the exact same image is reused.
  for (let i = project.versions.length - 1; i >= 0 && id; i--) {
    const revision = project.versions[i]
    const file = revision.files.find((candidate) => candidate.id === id)
    if (!file) continue
    const run = revision.runs?.find((candidate) => candidate.variant === file.opts.variant)
    for (const { status, image } of run?.steps ?? []) {
      if (status === 'done' && image?.layer && image.src && !layers.has(image.src))
        layers.set(image.src, image)
    }
    if (file.clonedLayers?.length) {
      const sources = imageSources(file.html)
      for (const { index, ...image } of file.clonedLayers) {
        const src = sources[index]
        if (src && !layers.has(src)) layers.set(src, { ...image, src })
      }
    }
    id = revision.parent
  }
  return layers
}

export function cloneLayers(project: Project, file: AppFile) {
  const layers = layerIndex(project, file.id)
  if (!layers.size) return
  const saved = imageSources(file.html).flatMap((src, index) => {
    const image = layers.get(src)
    if (!image) return []
    layers.delete(src)
    const { src: _, ...metadata } = image
    return [{ ...metadata, index }]
  })
  return saved.length ? saved : undefined
}
