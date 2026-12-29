import test from 'node:test'
import assert from 'node:assert/strict'
import { codexEvents } from '../server/codex.mjs'

test('Codex emits public commentary and tool lifecycles without CLI payloads', () => {
  const steps = []
  const events = codexEvents((s) => steps.push(s))
  events.accept({ type: 'thread.started', thread_id: 'private' })
  events.accept({ type: 'turn.started' })
  const item = (event, type, fields = {}) =>
    events.accept({ type: event, item: { id: 'item_1', type, ...fields } })
  for (const type of ['agent_message', 'reasoning', 'error', 'command_execution', 'tool_call']) {
    item('item.completed', type, { phase: 'final_answer', text: 'private', command: 'private' })
  }
  item('item.completed', 'agent_message', { phase: 'commentary', text: '已查看需求。' })
  item('item.completed', 'agent_message', { phase: 'commentary', text: '<script>private</script>' })
  item('item.completed', 'mcp_tool_call', { server: 'other', tool: 'read_brief' })
  const tool = { id: 'item_2', server: 'forma', tool: 'write_page', arguments: { html: 'private' } }
  item('item.started', 'mcp_tool_call', { ...tool, status: 'in_progress' })
  item('item.completed', 'mcp_tool_call', { ...tool, status: 'completed', result: { content: ['private'] } })
  events.accept({ type: 'turn.completed', usage: { private: true } })
  assert.ok(events.finish(false))
  assert.deepEqual(
    steps.map((s) => s.kind),
    ['session', 'session', 'generate', 'message', 'write', 'write', 'generate'],
  )
  assert.equal(steps[3].title, '已查看需求。')
  assert.equal(steps[4].id, steps[5].id)
  assert.equal(steps[4].at, steps[5].at)
  assert.equal(steps[5].status, 'done')
  assert.doesNotMatch(JSON.stringify(steps), /private/)
})

test('interrupted or rejected writes never count as a saved page', () => {
  for (const cancel of [true, false]) {
    const steps = []
    const events = codexEvents((s) => steps.push(s))
    const item = { id: 'item_1', type: 'mcp_tool_call', server: 'forma', tool: 'edit_page' }
    events.accept({ type: 'thread.started' })
    events.accept({ type: 'turn.started' })
    events.accept({ type: 'item.started', item })
    if (!cancel) {
      events.accept({
        type: 'item.completed',
        item: { ...item, status: 'failed', error: { message: 'private' } },
      })
      events.accept({ type: 'turn.completed' })
    }
    assert.equal(events.finish(cancel), false)
    assert.equal(steps.filter((s) => s.kind === 'write').at(-1).status, cancel ? 'cancelled' : 'failed')
    assert.doesNotMatch(JSON.stringify(steps), /private/)
  }
})

test('solo asset reporting listens only for successful recognized page-write metadata', () => {
  const steps = []
  const tracker = codexEvents((step) => steps.push(step))
  const submit = (tool, illustration, status = 'completed') =>
    tracker.accept({
      type: 'item.completed',
      item: {
        type: 'mcp_tool_call',
        id: String(steps.length),
        server: 'forma',
        tool,
        status,
        result: { structured_content: { illustration }, content: ['private'] },
      },
    })
  submit('write_page', 'private')
  submit('read_page', 'winter-sky.avif')
  submit('edit_page', 'winter-sky.avif', 'failed')
  assert.equal(steps.filter((s) => s.kind === 'tool').length, 0)
  submit('write_page', 'winter-sky.avif')
  submit('edit_page', 'winter-sky.avif')
  const art = steps.filter((s) => s.kind === 'tool')
  assert.equal(art.length, 1)
  assert.equal(art[0].actor, undefined)
  assert.equal(art[0].title, '使用内置插画 winter-sky.avif')
  assert.doesNotMatch(JSON.stringify(steps), /private/)
})
