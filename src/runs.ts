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

// Only generated WebP data can appear in the studio itself. Never load a URL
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
    src.length > 256 * 1024 ||
    !/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(src) ||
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
function parseStep(raw: unknown): Step {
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

export async function readGeneration(response: Response, report: Report, draft?: (html: string) => void) {
  if (!response.body) throw Error(invalid)
  const reader = response.body.pipeThrough(new TextDecoderStream('utf-8', { fatal: true })).getReader()
  let buffer = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      const lines = (buffer + (value ?? '')).split('\n')
      buffer = done ? '' : lines.pop()!
      // A serialized 256 KiB HTML file can expand to six times its input length.
      if (buffer.length > 2 * 1024 * 1024) throw Error(invalid)
      for (const line of lines) {
        if (!line.trim()) continue
        let event
        try {
          event = JSON.parse(line)
        } catch {
          throw Error(invalid)
        }
        if (event?.type === 'step') report(parseStep(event.step))
        else if (
          event?.type === 'draft' &&
          typeof event.html === 'string' &&
          event.html &&
          new Blob([event.html]).size <= 262144
        )
          draft?.(event.html)
        else if (event?.type === 'error' && typeof event.error === 'string') throw Error(event.error)
        else if (
          event?.type === 'result' &&
          typeof event.html === 'string' &&
          typeof event.model === 'string'
        )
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

export function newRun(variant: Variant, model: string): Run {
  return { variant, model, started: Date.now(), status: 'running', steps: [] }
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
