// Apply before enabling this invocation's only purpose-specific tools.
const disabled = [
  'browser_use_external',
  'in_app_browser',
  'in_app_local_automation',
  'incremental_exec_tools',
  'shell_snapshot',
  'skill_mcp_dependency_install',
  'hooks',
  'goals',
  'workspace_dependencies',
  'remote_plugin',
  'mentions_v2',
  'tool_suggest',
  'sleep_tool',
  'memories',
  'mcp_connection_sharing',
]
const common = [
  '--ignore-rules',
  '--enable',
  'skip_host_skill_discovery',
  ...disabled.flatMap((feature) => ['--disable', feature]),
  '-c',
  'project_doc_max_bytes=0',
  '-c',
  'mcp_servers={}',
  '-c',
  'shell_environment_policy.inherit="none"',
]
// Some models can reach MCP and image tools only through Codex's isolated
// JS host. Its exec is not a shell. Leave shell, browser and web tools off.
export const deskRestrictions = [...common, '--enable', 'code_mode_host', '-c', 'approval_policy="never"']
export const soloRestrictions = [...common, '--disable', 'code_mode', '--disable', 'code_mode_host']
export const noAgents = ['--disable', 'multi_agent', '--disable', 'multi_agent_v2']

// Codex reports native delegation both as a tool_call with its namespace
// attached and as a collab_tool_call. Only the latter can establish a child
// identity in createTeam. Never grant a role on the generic envelope.
const coordination = new Set([
  'spawn_agent',
  'wait_agent',
  'list_agents',
  'followup_task',
  'send_message',
  'interrupt_agent',
])
const teamTools = new Set(Array.from(coordination, (name) => 'collaboration' + name))

// The feature flags and sandbox restrict the tools before a turn starts.
// If the CLI reports a different tool surface, discard the turn as well.
export function checkDeskTool({ item }, mode) {
  if (!item) return
  switch (item.type) {
    case 'tool_call':
      if ((mode === 'team' || mode === 'image') && ['exec', 'wait'].includes(item.tool)) return
      if (mode === 'team' && teamTools.has(item.tool)) return
      break
    case 'mcp_tool_call':
      if (mode === 'team' && item.server === 'forma') return
      break
    case 'collab_tool_call':
      if (mode === 'team') return
      break
    case 'image_generation':
    case 'image_generation_call':
      if (mode === 'image') return
      break
    case 'command_execution':
    case 'file_change':
    case 'view_image':
    case 'web_search':
    case 'web_search_call':
    case 'browser_use':
      break
    default:
      if (typeof item.type === 'string' && item.type.endsWith('_tool_call')) break
      return
  }
  throw Error('执行工具超出本次任务范围。')
}
