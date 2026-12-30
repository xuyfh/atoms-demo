const idleDelay = 8000
const busyDelay = 2500
const grace = 45000
const lifetime = 260000
const offline = '演示通道暂时不可用，请检查连接。'
const active = ['reading', 'writing', 'checking']
const emptyStats = () => ({ invited: 0, bound: 0, remaining: 0, queued: 0 })

export function createCoordinator({ runner, request, notify }) {
  const jobs = new Map()
  let stats = emptyStats(),
    paused = false,
    online = false,
    closed = false,
    error
  let connection,
    timer,
    running,
    controlling = false,
    wake = false

  function snapshot() {
    return {
      online,
      paused,
      stats: { ...stats },
      jobs: Array.from(jobs.values(), ({ phase, variant }) => ({ phase, variant })),
      ...(error ? { error } : {}),
    }
  }
  function publish() {
    try {
      notify(snapshot())
    } catch {
      /* A detached UI must not interrupt supervision. */
    }
  }

  // Never let a response from an old connection start work after a reconnect.
  async function send(session, action, payload = {}) {
    if (!session || session.signal.aborted) throw Error(offline)
    let timeout, interrupt
    const deadline = new Promise((_, reject) => {
      interrupt = () => reject(Error(offline))
      timeout = setTimeout(interrupt, 16000)
      session.signal.addEventListener('abort', interrupt, { once: true })
    })
    try {
      const result = await Promise.race([request(action, payload), deadline])
      if (session.signal.aborted || !result || typeof result !== 'object') throw Error(offline)
      return result
    } finally {
      clearTimeout(timeout)
      session.signal.removeEventListener('abort', interrupt)
    }
  }

  function forget(id) {
    jobs.delete(id)
    try {
      runner.drop(id)
    } catch {
      /* Runner leases have an independent deadline. */
    }
  }
  function expire() {
    for (const [id, entry] of jobs) if (Date.now() >= entry.until) forget(id)
  }
  async function report(session, id, entry) {
    if (entry.phase !== 'failed') {
      try {
        const result = runner.state(id)
        if (active.includes(result.phase)) entry.phase = result.phase
        else if (result.phase === 'done' && typeof result.html === 'string') {
          entry.phase = 'done'
          return finish(session, id, { html: result.html })
        } else entry.phase = 'failed'
      } catch {
        entry.phase = 'failed'
      }
    }
    if (entry.phase === 'failed') return finish(session, id, { error: 'failed' })
    const reply = await send(session, 'progress', { id, phase: entry.phase })
    if (typeof reply.cancelled !== 'boolean') throw Error(offline)
    if (reply.cancelled || Date.now() >= entry.until) forget(id)
    else entry.until = Math.min(entry.deadline, Date.now() + grace)
  }
  async function finish(session, id, result) {
    const reply = await send(session, 'finish', { id, ...result })
    if (reply.ok !== true && reply.cancelled !== true) throw Error(offline)
    forget(id)
  }
  async function poll(session) {
    const started = Date.now()
    const result = await send(session, 'poll')
    if (Date.now() - started >= grace) throw Error(offline)
    for (const key of Object.keys(stats)) {
      const value = result.stats?.[key]
      if (Number.isSafeInteger(value) && value >= 0) stats[key] = value
    }
    const job = result.job
    if (!job) return
    const { id, variant } = job
    if (typeof id !== 'string' || !id || jobs.has(id)) throw Error(offline)
    const entry = {
      phase: 'failed',
      variant: variant === 'B' ? 'B' : 'A',
      deadline: started + lifetime,
      until: started + grace,
    }
    jobs.set(id, entry)
    if (!paused) {
      try {
        const state = runner.start(job)
        if (active.includes(state.phase)) entry.phase = state.phase
        else if (state.phase === 'done') entry.phase = 'done'
      } catch {
        /* Return only a generic failure for a rejected job. */
      }
    }
    if (!active.includes(entry.phase)) await report(session, id, entry)
  }

  async function cycle(session) {
    try {
      // Settle both reports before allowing another cycle to touch either job.
      const results = await Promise.allSettled(Array.from(jobs, ([id, job]) => report(session, id, job)))
      if (results.some((r) => r.status === 'rejected')) throw Error(offline)
      if (!paused && jobs.size < 2) await poll(session)
      if (session !== connection) return
      online = true
      error = undefined
    } catch {
      if (session !== connection) return
      online = false
      error = offline
    }
  }

  function schedule(immediate = false) {
    clearTimeout(timer)
    if (closed) return
    if (running || controlling) {
      wake ||= immediate
      return
    }
    const ready = immediate || wake
    wake = false
    expire()
    publish()
    if (!connection) {
      // A brief outage can be recovered, but never keep unattended work alive
      // indefinitely or attempt delivery after a long suspended session.
      if (jobs.size)
        timer = setTimeout(
          () => schedule(),
          Math.max(0, Math.min(...Array.from(jobs.values(), (j) => j.until)) - Date.now()),
        )
      return
    }
    if (paused && !jobs.size) return
    if (!ready) {
      timer = setTimeout(() => schedule(true), jobs.size ? busyDelay : idleDelay)
      return
    }
    running = cycle(connection).finally(() => {
      running = undefined
      schedule()
    })
  }

  function setConnected(value) {
    if (closed || !!value === !!connection) return
    connection?.abort()
    connection = value ? new AbortController() : undefined
    online = false
    error = undefined
    schedule(true)
  }

  async function control(action) {
    if (closed || controlling || !['invite', 'pause', 'resume', 'revoke'].includes(action))
      throw Error('暂时不能执行该操作。')
    controlling = true
    clearTimeout(timer)
    const session = connection
    try {
      if (action === 'pause' || action === 'revoke') paused = true
      if (action === 'revoke') {
        jobs.clear()
        runner.clear()
      }
      publish()
      if (running) await running
      if (!session || session.signal.aborted) throw Error(offline)
      if (action === 'resume') {
        paused = false
        wake = true
        return { ok: true }
      }
      const result = await send(session, action)
      online = true
      error = undefined
      if (action === 'invite') {
        const { token, expiresAt } = result
        if (typeof token !== 'string' || !token || !Number.isSafeInteger(expiresAt)) throw Error(offline)
        stats.invited++
        return { token, expiresAt }
      }
      if (result.ok !== true) throw Error(offline)
      if (action === 'revoke') {
        stats = { ...emptyStats(), remaining: stats.remaining }
        jobs.clear()
      }
      return { ok: true }
    } catch {
      if (session === connection) {
        online = false
        error = offline
      }
      throw Error(offline)
    } finally {
      controlling = false
      schedule()
    }
  }

  function close() {
    if (closed) return
    closed = true
    clearTimeout(timer)
    connection?.abort()
    connection = undefined
    paused = true
    online = false
    jobs.clear()
    runner.stop()
  }
  return { snapshot, setConnected, control, close }
}
