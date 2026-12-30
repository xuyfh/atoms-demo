import {
  imageLayers,
  runStates,
  stepKinds,
  type GeneratedImage,
  type Run,
  type Step,
  type TeamTask,
  type Variant,
  uid,
} from './model'
import { isActor } from './team'
import { MAX_HTML } from './limits.mjs'
import { imageFormat } from './inline-image.mjs'

export type Report = (step: Step) => void
const invalid = '执行记录不完整，请重试。'

function parseTasks(input: unknown): TeamTask[] {
  if (!Array.isArray(input) || !input.length || input.length > 3) throw Error(invalid)
  const roles = new Set()
  const tasks = input.map((item): TeamTask => {
    const { actor, title, description } = item ?? {}
    if (
      !isActor(actor) ||
      actor === 'mike' ||
      roles.has(actor) ||
      typeof title !== 'string' ||
      !title.trim() ||
      typeof description !== 'string' ||
      !description.trim()
    )
      throw Error(invalid)
    roles.add(actor)
    return { actor, title, description }
  })
  if (!roles.has('alex')) throw Error(invalid)
  return tasks
}

// Only generated PNG and WebP data can appear in the studio itself. Never load a URL
// supplied by a worker or keep finished artwork on an unfinished event.
function parseImage(raw: unknown, status: Step['status']): GeneratedImage | undefined {
  if (status !== 'done' && raw === undefined) return
  if (!raw || typeof raw !== 'object') throw Error(invalid)
  const { id, name, layer, columns, rows, src, width, height } = raw as Partial<GeneratedImage>
  if (typeof id !== 'string' || !/^image-[1-9]\d*$/.test(id) || typeof name !== 'string' || !name.trim())
    throw Error(invalid)
  const request: GeneratedImage = { id, name }
  if (layer !== undefined) {
    if (typeof layer !== 'string' || !Object.hasOwn(imageLayers, layer)) throw Error(invalid)
    request.layer = layer
  }
  if (layer && layer !== 'background') {
    if (
      !columns ||
      !Number.isInteger(columns) ||
      columns < 1 ||
      columns > 3 ||
      !rows ||
      !Number.isInteger(rows) ||
      rows < 1 ||
      rows > (layer === 'prizes' ? 2 : 1)
    )
      throw Error(invalid)
    request.columns = columns
    request.rows = rows
  } else if (columns !== undefined || rows !== undefined) throw Error(invalid)
  if (status !== 'done') {
    if (src !== undefined || width !== undefined || height !== undefined) throw Error(invalid)
    return request
  }
  if (
    typeof src !== 'string' ||
    src.length > MAX_HTML ||
    !imageFormat(src) ||
    !width ||
    !Number.isSafeInteger(width) ||
    width < 1 ||
    !height ||
    !Number.isSafeInteger(height) ||
    height < 1 ||
    (columns && rows && (width % columns !== 0 || width / columns !== height / rows))
  )
    throw Error(invalid)
  return { ...request, src, width, height }
}

// Treat transport frames as untrusted and persist only the display fields.
export function parseStep(raw: unknown): Step {
  if (!raw || typeof raw !== 'object') throw Error(invalid)
  const { id, kind, title, detail, status, at, ended, actor, tasks, handoff, illustration, image } =
    raw as Partial<Step>
  if (
    (actor !== undefined && !isActor(actor)) ||
    (kind === 'image' ? actor !== 'alex' : image !== undefined) ||
    (illustration !== undefined &&
      (illustration !== 'winter-sky.avif' || kind !== 'tool' || status !== 'done')) ||
    (handoff !== undefined && (typeof handoff !== 'boolean' || kind !== 'message' || !actor)) ||
    (kind === 'delegate' && !actor) ||
    (kind === 'plan' && (actor !== 'mike' || status !== 'done')) ||
    typeof id !== 'string' ||
    !id ||
    !kind ||
    !stepKinds.includes(kind) ||
    typeof title !== 'string' ||
    (detail !== undefined && typeof detail !== 'string') ||
    !status ||
    !runStates.includes(status) ||
    typeof at !== 'number' ||
    !Number.isFinite(at) ||
    (ended !== undefined && !Number.isFinite(ended))
  )
    throw Error(invalid)
  return {
    id,
    kind,
    title,
    detail,
    status,
    at,
    ended,
    actor,
    ...(kind === 'image' ? { image: parseImage(image, status) } : {}),
    ...(illustration ? { illustration } : {}),
    ...(handoff ? { handoff } : {}),
    ...(kind === 'plan' ? { tasks: parseTasks(tasks) } : {}),
  }
}

// Each UTF-8 byte may require up to six JSON characters. Leave room for
// metadata and bound each frame, including those arriving in a single chunk.
const maxFrame = 6 * MAX_HTML + 65536

function validPage(html: unknown): html is string {
  return (
    typeof html === 'string' &&
    html.length > 0 &&
    html.length <= MAX_HTML &&
    new Blob([html]).size <= MAX_HTML
  )
}

export async function readGeneration(response: Response, report: Report, draft?: (html: string) => void) {
  if (!response.body) throw Error(invalid)
  const reader = response.body.pipeThrough(new TextDecoderStream('utf-8', { fatal: true })).getReader()
  const parts: string[] = []
  let length = 0
  try {
    for (;;) {
      // Scan each chunk once. A multi-megabyte image may span hundreds of
      // network reads; concatenate only when this frame is complete.
      const { value = '', done } = await reader.read()
      let start = 0
      while (start < value.length || (done && length)) {
        const end = value.indexOf('\n', start)
        const part = value.slice(start, end < 0 ? value.length : end)
        length += part.length
        if (length > maxFrame) throw Error(invalid)
        if (part) parts.push(part)
        if (end < 0 && !done) break
        start = end + 1
        const line = parts.join('')
        parts.length = 0
        length = 0
        if (!line.trim()) continue
        let event
        try {
          event = JSON.parse(line)
        } catch {
          throw Error(invalid)
        }
        if (event?.type === 'step') report(parseStep(event.step))
        else if (event?.type === 'draft' && validPage(event.html)) draft?.(event.html)
        else if (event?.type === 'error' && typeof event.error === 'string') throw Error(event.error)
        else if (event?.type === 'result' && validPage(event.html) && typeof event.model === 'string')
          return { html: event.html as string, model: event.model as string }
        else throw Error(invalid)
      }
      if (done) throw Error(invalid)
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export function newRun(variant: Variant, model: string, publicCodex = false): Run {
  return {
    variant,
    model,
    ...(publicCodex ? { publicCodex: true } : {}),
    started: Date.now(),
    status: 'running',
    steps: [],
  }
}

export function updateStep(run: Run, step: Step): Run {
  const steps = run.steps.slice()
  const index = steps.findIndex((s) => s.id === step.id)
  if (index < 0) steps.push(step)
  else steps[index] = step
  return { ...run, steps }
}

export function finish(run: Run, status: Exclude<Run['status'], 'running'>): Run {
  const ended = Date.now()
  return {
    ...run,
    ended,
    status,
    steps: run.steps.map((step) =>
      step.status === 'running'
        ? {
            ...step,
            status: status === 'cancelled' ? 'cancelled' : 'failed',
            ended,
            ...(step.kind === 'image' ? { detail: undefined } : {}),
          }
        : step,
    ),
  }
}

export function startStep(report: Report, kind: Step['kind'], title: string, detail?: string) {
  const step = { id: uid(), kind, title, at: Date.now() }
  report({ ...step, status: 'running', detail })
  return (info = detail, failed = false) =>
    report({ ...step, detail: info, status: failed ? 'failed' : 'done', ended: Date.now() })
}
