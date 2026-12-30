import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto'

// Only finished, locally generated team pages are cached. A guest can only
// choose a digest validated by their own invitation, never supply source or paths.
export function openDeskPages(db, secret) {
  if (!secret) throw Error('需要本机配对密钥。')
  const key = hkdfSync('sha256', secret, 'forma', 'desk/verified-pages/v1', 32)
  db.exec(
    'PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS team_pages(job_id TEXT PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE, payload BLOB NOT NULL) STRICT;',
  )
  function save(id, html, digest) {
    const nonce = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, nonce)
    cipher.setAAD(Buffer.from(digest))
    const content = Buffer.concat([nonce, cipher.update(html, 'utf8'), cipher.final(), cipher.getAuthTag()])
    db.prepare('INSERT INTO team_pages(job_id,payload) VALUES(?,?)').run(id, content)
  }
  function read(hash, since) {
    const row = db
      .prepare(
        'SELECT payload FROM team_pages JOIN jobs ON jobs.id=job_id WHERE digest=? AND generated>? ORDER BY generated DESC LIMIT 1',
      )
      .get(hash, since)
    if (!row) throw Error('该团队版本已到期或未由本机生成。')
    const { payload } = row
    const decipher = createDecipheriv('aes-256-gcm', key, payload.subarray(0, 12))
    decipher.setAAD(Buffer.from(hash))
    decipher.setAuthTag(payload.subarray(-16))
    const bytes = Buffer.concat([decipher.update(payload.subarray(12, -16)), decipher.final()])
    if (createHash('sha256').update(bytes).digest('hex') !== hash) throw Error('团队版本校验失败。')
    return bytes.toString('utf8')
  }
  return { read, save }
}
