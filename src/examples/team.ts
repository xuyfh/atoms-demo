import { blank, uid, type Project } from '../model'
import html from './team-page.html?raw'
import { recording, request } from './team-run'

export function teamExample(projects: Project[] = []): Project {
  const existing = projects.find((p) => p.example === 'team' && p.versions.some((v) => v.recorded))
  if (existing) return { ...existing, active: existing.versions.findIndex((v) => v.recorded) }
  const name = '橙光饮水'
  return {
    ...blank(),
    name,
    example: 'team',
    active: 0,
    versions: [
      {
        id: uid(),
        chosen: 0,
        time: Date.now(),
        prompt: request,
        files: [{ id: uid(), title: name, model: 'Codex CLI · 团队回放', html, opts: { variant: 'A' } }],
        runs: [recording],
        recorded: true,
        summary: '团队完成了饮水记录页。点击加一杯，观察水波进度，记录会保存在本机。',
      },
    ],
  }
}
