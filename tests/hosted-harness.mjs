// Adapter for D1's asynchronous prepared statements and atomic batch boundary.
// SQLite executes the actual application SQL. No hosted resources are contacted.
export function fakeD1(sqlite) {
  const total = sqlite.prepare('SELECT total_changes() AS n')
  const last = sqlite.prepare('SELECT last_insert_rowid() AS id')
  function prepare(sql, params = []) {
    const stmt = sqlite.prepare(sql)
    function execute() {
      const start = total.get().n
      const results = stmt.all(...params).map((row) => ({ ...row }))
      return {
        success: true,
        meta: { changes: total.get().n - start, last_row_id: last.get().id },
        results,
      }
    }
    return {
      bind: (...args) => prepare(sql, args),
      async first(column) {
        const entry = stmt.get(...params)
        if (!entry) return null
        return column === undefined ? { ...entry } : entry[column]
      },
      async all() {
        return execute()
      },
      async run() {
        return execute()
      },
      execute,
    }
  }
  return {
    prepare,
    async batch(statements) {
      sqlite.exec('BEGIN IMMEDIATE')
      try {
        const responses = statements.map((statement) => statement.execute())
        sqlite.exec('COMMIT')
        return responses
      } catch (error) {
        sqlite.exec('ROLLBACK')
        throw error
      }
    },
  }
}

export function fakeR2() {
  const objects = new Map()
  return {
    async put(key, data) {
      const bytes = new Uint8Array(await new Response(data).arrayBuffer())
      objects.set(key, bytes)
      return { key, size: bytes.byteLength }
    },
    async get(key) {
      const bytes = objects.get(key)
      if (!bytes) return null
      return {
        key,
        size: bytes.byteLength,
        async text() {
          return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
        },
        async arrayBuffer() {
          return bytes.slice().buffer
        },
      }
    },
    async delete(key) {
      for (const name of Array.isArray(key) ? key : [key]) objects.delete(name)
    },
    async list({ prefix = '' } = {}) {
      return {
        objects: Array.from(objects.keys())
          .filter((k) => k.startsWith(prefix))
          .map((key) => ({ key })),
        truncated: false,
      }
    },
  }
}
