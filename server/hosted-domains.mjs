// Sites owns DNS and TLS for the entire deployment. D1 stores only the
// app's published revision. A workspace membership cannot modify site DNS.
function fail(status, message) {
  throw Object.assign(Error(message), { status })
}

export async function hostedDomains({ db, method, parts, body, user, role, origin }) {
  const [root, project, resource, action] = parts
  if (root !== 'projects' || resource !== 'domains') return
  if (!user?.id || !role) fail(403, '当前账号没有该项目的访问权限。')
  const release = parts.length === 4 && action === 'publication'
  if (release && (method === 'PUT' || method === 'DELETE')) {
    if (role !== 'owner') fail(403, '只有项目所有者可以更改线上版本。')
    const publish = method === 'PUT'
    const version = publish ? body?.version : null
    if (publish && (!Number.isSafeInteger(version) || version < 1)) fail(400, '请选择有效版本。')

    // Keep permission, project scope, version existence and the event counter
    // in the same mutation. The row might change while awaiting an earlier read.
    const result = await db
      .prepare(
        `
      UPDATE projects
      SET published_version=?, published_at=?, domain_epoch=domain_epoch+1
      WHERE id=?
        AND EXISTS (SELECT 1 FROM members WHERE project_id=projects.id AND user_id=? AND role='owner')
        AND (? IS NULL OR EXISTS (SELECT 1 FROM versions WHERE project_id=projects.id AND version=?))
    `,
      )
      .bind(version, publish ? Date.now() : null, project, user.id, version, version)
      .run()
    if (!result.meta.changes) {
      const membership = await db
        .prepare('SELECT role FROM members WHERE project_id=? AND user_id=?')
        .bind(project, user.id)
        .first()
      if (membership?.role !== 'owner') fail(403, '项目权限已变更，请重新打开。')
      fail(404, '该版本不存在。')
    }
  } else if (parts.length !== 3 || method !== 'GET') {
    fail(405, '自定义域名由站点所有者在 ChatGPT Sites 中管理。')
  }

  const row = await db
    .prepare(
      `
    SELECT p.published_version AS version, p.published_at AS updated
    FROM projects p JOIN members m ON m.project_id=p.id
    WHERE p.id=? AND m.user_id=?
  `,
    )
    .bind(project, user.id)
    .first()
  if (!row) fail(403, '当前账号没有该项目的访问权限。')
  return {
    publication: row.version == null ? null : { version: row.version, updated: row.updated },
    site: { url: new URL('/', origin).href },
    target: '',
    domains: [],
  }
}
