import { createHash } from 'node:crypto'
import { closeSync, openSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isDeskBrief } from '../src/desk-brief.mjs'
import { generateDeskPage } from './desk-generate.mjs'
import { MAX_HTML, pageIssue } from './html.mjs'
import { TEAM_JOB_MS, validDeskPrompt } from '../src/desk-protocol.mjs'
import { createDeskEvents } from './desk-events.mjs'
import { openDeskPages } from './desk-pages.mjs'

const teamFields = new Set(['id', 'prompt', 'team', 'recipient', 'variant', 'previousDigest'])
const members = new Set(['mike', 'alex', 'emma', 'bob'])

const duration = 260000
const day = 86400000
const retention = 7 * day
const phases = ['reading', 'writing', 'checking']
const digest = (text) => createHash('sha256').update(text).digest('hex')
const validText = (value, limit = 65536) =>
  typeof value === 'string' &&
  value.length <= limit &&
  value.isWellFormed() &&
  !value.includes('\0') &&
  Buffer.byteLength(value) <= limit

function checkId(id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id))
    throw Error('任务编号无效。')
}

function parseJob(job) {
  if (job?.team === true && !Array.isArray(job) && typeof job === 'object') {
    const { id, prompt, variant, recipient, previousDigest } = job
    checkId(id)
    if (
      Object.keys(job).some((k) => !teamFields.has(k)) ||
      !['A', 'B'].includes(variant) ||
      (recipient !== undefined && !members.has(recipient)) ||
      (previousDigest !== undefined &&
        (typeof previousDigest !== 'string' || !/^[0-9a-f]{64}$/.test(previousDigest))) ||
      !validDeskPrompt(prompt)
    )
      throw Error('无效的团队任务。')
    return { id, prompt, variant, team: true, recipient, previousDigest }
  }
  if (
    !job ||
    typeof job !== 'object' ||
    Array.isArray(job) ||
    Object.keys(job).some((k) => !['id', 'prompt', 'previous', 'variant'].includes(k))
  )
    throw Error('任务格式无效。')
  const { id, prompt, variant } = job
  const previous = job.previous ?? ''
  checkId(id)
  if (!validText(previous) || !isDeskBrief(prompt, !!previous) || !['A', 'B'].includes(variant))
    throw Error('任务内容无效。')
  return { id, prompt, previous, variant }
}

// Record a reservation before launching a process. Even if the owner quits
// unexpectedly, another instance sees the outstanding leases and daily usage.
// Team pages use a separate authenticated, encrypted cache with the same retention.
function openLedger(dir) {
  const file = join(dir, 'desk-runner.sqlite')
  closeSync(openSync(file, 'a', 0o600))
  const db = new DatabaseSync(file)
  try {
    db.exec(`PRAGMA busy_timeout=2000;
      CREATE TABLE IF NOT EXISTS jobs(
        id TEXT PRIMARY KEY,
        started INTEGER NOT NULL,
        active_until INTEGER NOT NULL,
        digest TEXT,
        generated INTEGER
      ) STRICT;`)
    return db
  } catch (e) {
    db.close()
    throw e
  }
}

function reserve(db, { id, previous, team }) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const now = Date.now()
    const until = now + (team ? TEAM_JOB_MS : duration)
    db.prepare('DELETE FROM jobs WHERE coalesce(generated, started) <= ?').run(now - retention)
    if (db.prepare('SELECT 1 FROM jobs WHERE id=?').get(id)) throw Error('该任务已处理。')
    if (
      previous &&
      !db.prepare('SELECT 1 FROM jobs WHERE digest=? AND generated>?').get(digest(previous), now - retention)
    )
      throw Error('仅支持修改最近七天由本机生成的网页。')
    const usage = db
      .prepare(
        `SELECT count(*) FILTER (WHERE started>=?) AS daily,
      count(*) FILTER (WHERE active_until>?) AS active FROM jobs`,
      )
      .get(Math.floor(now / day) * day, now)
    if (usage.daily >= 24) throw Error('今日生成次数已达上限。')
    if (usage.active >= 2) throw Error('本机生成任务已满。')
    db.prepare('INSERT INTO jobs(id,started,active_until) VALUES(?,?,?)').run(id, now, until)
    db.exec('COMMIT')
    return until
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

async function generateTeam(...args) {
  const { generateDeskTeam } = await import('./desk-team.mjs')
  return generateDeskTeam(...args)
}

export function createDeskRunner({ dir, generate = generateDeskPage, secret, teamGenerate = generateTeam }) {
  if (typeof generate !== 'function') throw Error('缺少网页生成器。')
  const db = openLedger(dir)
  const pages = secret ? openDeskPages(db, secret) : undefined
  const jobs = new Map()
  // Remove expired rows even if no further visitors arrive.
  function prune() {
    db.prepare('DELETE FROM jobs WHERE coalesce(generated, started) <= ?').run(Date.now() - retention)
  }
  if (pages) prune()
  const timer = pages
    ? setInterval(() => {
        try {
          prune()
        } catch {
          /* Retention is also checked on every read. */
        }
      }, 3600000).unref()
    : null
  let stopped = false

  function drop(id) {
    checkId(id)
    const entry = jobs.get(id)
    if (!entry) return
    jobs.delete(id)
    clearTimeout(entry.timer)
    if (phases.includes(entry.phase)) {
      entry.controller.abort()
      db.prepare('UPDATE jobs SET active_until=0 WHERE id=?').run(id)
    }
  }

  // A suspended laptop can wake after the absolute deadline but before its
  // timer callback runs. Do not deliver or attest a late page in that window.
  function current(id, entry) {
    if (jobs.get(id) !== entry) return false
    if (entry.until > Date.now()) return true
    drop(id)
    return false
  }

  function state(id) {
    checkId(id)
    const entry = jobs.get(id)
    if (!entry || !current(id, entry)) throw Error('任务已过期或不存在。')
    return {
      id,
      phase: entry.phase,
      ...(entry.phase === 'done' ? { html: entry.html } : {}),
      ...entry.events?.snapshot(),
    }
  }

  async function run({ id, prompt, previous, variant, team, recipient }, entry) {
    try {
      const phaseChanged = (phase) => {
        if (!current(id, entry) || !phases.includes(entry.phase)) return
        if (!phases.includes(phase) || phases.indexOf(phase) < phases.indexOf(entry.phase))
          throw Error('生成阶段无效。')
        entry.phase = phase
      }
      const html = team
        ? await teamGenerate(
            { prompt, previous, variant, recipient },
            entry.controller.signal,
            phaseChanged,
            (step) => {
              if (current(id, entry)) entry.events.emit(step)
            },
          )
        : await generate({ prompt, previous, variant }, entry.controller.signal, phaseChanged)
      if (team) await entry.events.flush()
      if (!current(id, entry)) return
      if (!validText(html, team ? MAX_HTML : 65536) || html === previous || pageIssue(html))
        throw Error('网页无效。')
      if (!current(id, entry)) return
      const hash = digest(html)
      db.exec('BEGIN IMMEDIATE')
      try {
        if (team) pages.save(id, html, hash)
        db.prepare('UPDATE jobs SET active_until=0,digest=?,generated=? WHERE id=?').run(hash, Date.now(), id)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
      entry.html = html
      entry.phase = 'done'
    } catch {
      if (jobs.get(id) !== entry) return
      entry.phase = 'failed'
      // If disk writes fail, the existing lease still expires automatically.
      try {
        db.prepare('UPDATE jobs SET active_until=0 WHERE id=?').run(id)
      } catch {}
    }
  }

  function start(input) {
    if (stopped) throw Error('本机任务服务已关闭。')
    const job = parseJob(input)
    const fingerprint = digest(JSON.stringify(job))
    const { id } = job
    const prior = jobs.get(id)
    if (prior) {
      if (prior.fingerprint !== fingerprint) throw Error('任务编号与内容不匹配。')
      return state(id)
    }
    if (job.team) {
      if (!pages) throw Error('主机未配对。')
      job.previous = job.previousDigest ? pages.read(job.previousDigest, Date.now() - retention) : ''
    }
    const until = reserve(db, job)
    const entry = {
      fingerprint,
      events: job.team ? createDeskEvents() : undefined,
      phase: 'reading',
      controller: new AbortController(),
      until,
      timer: setTimeout(
        () => {
          try {
            drop(id)
          } catch {
            /* The lease expires without another write. */
          }
        },
        Math.max(0, until - Date.now()),
      ).unref(),
    }
    jobs.set(id, entry)
    void run(job, entry)
    return state(id)
  }

  function clear() {
    let failure
    for (const id of jobs.keys()) {
      try {
        drop(id)
      } catch (e) {
        failure ??= e
      }
    }
    if (failure) throw failure
  }

  function stop() {
    if (stopped) return
    stopped = true
    clearInterval(timer)
    try {
      clear()
    } finally {
      db.close()
    }
  }
  return { start, state, drop, clear, stop }
}
