const el = (id) => document.getElementById(id)
const site = '%%SITE%%'
const gateway = site + '/desk-gateway'
const acceptance = location.hash === '#acceptance'
if (acceptance) {
  el('invite').textContent = '创建两次验收邀请'
  el('purpose').textContent = '仅本次验收，两次团队任务，UTC 零点过期。'
}
let relay,
  popup,
  stream,
  link,
  state,
  busy = false
const notice = (message) => {
  el('notice').textContent = message
}
async function post(action, payload = {}) {
  const response = await fetch('/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    mode: 'same-origin',
    redirect: 'error',
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(action === 'reply' ? 20000 : 50000),
  })
  if (!response.ok) throw Error()
  return response.json()
}
function paint() {
  const { online, paused, stats, jobs, error } = state || {}
  const connected = online && stream?.readyState === EventSource.OPEN
  el('status').className = connected && !paused ? 'on' : ''
  el('status').textContent = paused
    ? '已暂停接单'
    : connected
      ? '在线 · 自动接单'
      : error
        ? '正在重新连接'
        : '正在连接站点'
  el('message').textContent = paused
    ? stats?.invited
      ? '恢复后，已有邀请仍然有效。'
      : '当前没有有效邀请。恢复接单后可创建新邀请。'
    : connected
      ? '已连接公网工作台，受邀任务将自动生成和迭代。'
      : error || '连接后，受邀浏览器提交的网页任务会自动运行。'
  el('toggle').textContent = paused ? '恢复接单' : '暂停接单'
  el('toggle').disabled = busy || (!connected && !paused)
  el('invite').disabled = busy || !connected || paused
  el('revoke').disabled = busy || !stream || (!stats?.invited && !link)
  el('activity').textContent = jobs?.length
    ? jobs
        .map(
          (job) =>
            job.variant +
            ' · ' +
            ({
              reading: '读取需求',
              writing: '生成网页',
              checking: '检查网页',
              failed: '生成失败',
              done: '交付作品',
            }[job.phase] || '处理中'),
        )
        .join('　')
    : connected
      ? '暂无进行中的任务'
      : '等待连接'
  if (stats && (connected || paused)) {
    el('bound').textContent = stats.bound
    el('unused').textContent = Math.max(0, stats.invited - stats.bound)
    el('left').textContent = stats.remaining + ' / 24'
    el('count').textContent = jobs.length
    el('connection').hidden = true
  }
  if (error && !connected) el('connection').hidden = false
}
function relayRequest({ data }) {
  const request = JSON.parse(data)
  const channel = new MessageChannel()
  const timer = setTimeout(() => done({ status: 0 }), 14000)
  function done(result) {
    clearTimeout(timer)
    channel.port1.close()
    void post('reply', { status: result?.status, data: result?.data, id: request.id }).catch(() => {})
  }
  channel.port1.onmessage = (event) => done(event.data)
  try {
    relay.postMessage(request, site, [channel.port2])
  } catch {
    done({ status: 0 })
  }
}
window.addEventListener('message', (event) => {
  if (event.origin !== site || event.data !== 'forma-desk-ready' || !event.source) return
  if (event.source !== el('relay').contentWindow && event.source !== popup) return
  relay = event.source
  if (stream) return
  stream = new EventSource('/events?team=1')
  stream.addEventListener('snapshot', (event) => {
    state = JSON.parse(event.data)
    paint()
  })
  stream.addEventListener('request', relayRequest)
  stream.onerror = paint
})
el('relay').src = gateway
setTimeout(() => {
  if (!state?.online) el('connection').hidden = false
}, 7500)
el('window').onclick = () => {
  popup = window.open(gateway, '_blank', 'popup,width=530,height=420')
}
function hideInvite() {
  link = null
  el('share').hidden = true
}
async function control(action) {
  if (busy) return
  busy = true
  notice('')
  paint()
  try {
    const reply = await post(action, action === 'invite' && acceptance ? { trial: true } : {})
    if (action === 'invite') {
      link = reply.link
      el('share').hidden = false
      el('expiry').textContent =
        '请私下发送，' + new Date(reply.expiresAt).toLocaleString('zh-CN', { hour12: false }) + ' 到期'
    }
    if (action === 'revoke') {
      hideInvite()
      notice('已撤销所有邀请，接单已暂停。')
    }
  } catch {
    notice('操作未确认，请检查连接并重试。')
  } finally {
    busy = false
    paint()
  }
}
el('invite').onclick = () => control('invite')
el('toggle').onclick = () => control(state?.paused ? 'resume' : 'pause')
el('revoke').onclick = () => el('confirm').showModal()
el('cancel').onclick = () => el('confirm').close()
el('confirm-revoke').onclick = () => {
  el('confirm').close()
  void control('revoke')
}
el('copy').onclick = async () => {
  if (!link) return
  try {
    await navigator.clipboard.writeText(link)
    notice('邀请链接已复制。仅限一人领取，请勿公开。')
  } catch {
    window.prompt('请复制一次性邀请链接并私下发送。', link)
  }
}
el('try').onclick = () => {
  if (!link) return
  window.open(link, '_blank', 'noopener,noreferrer')
  hideInvite()
  notice('已在新窗口打开邀请。请为其他人单独创建链接。')
}
