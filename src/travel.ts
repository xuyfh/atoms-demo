import { scenery, spots } from './scenery.ts'
import type { Options } from './model.ts'

function itinerary(prompt: string) {
  const n =
    [...prompt.matchAll(/(\d{1,2}|十[一二三四]?|[一二两三四五六七八九])\s*(?:天|日(?![起至到])|days?)/gi)]
      .filter((m) => !/[月\d/-]$/.test(prompt.slice(0, m.index)))
      .at(-1)?.[1] || '3'
  const count =
    Number(n) ||
    (n.startsWith('十') ? 10 : 0) +
      '〇一二三四五六七八九'.indexOf(n.replace('两', '二').replace('十', '') || '〇')
  const match = [...prompt.matchAll(/(?:(20\d\d)[年./-])?(\d{1,2})[月./-](\d{1,2})[日号]?/g)].at(-1)
  let date = '2027-04-12'
  if (match) {
    const iso = [match[1] || '2027', match[2].padStart(2, '0'), match[3].padStart(2, '0')].join('-')
    const d = new Date(iso)
    if (Number.isFinite(d.valueOf()) && d.toISOString().startsWith(iso)) date = iso
  }
  return { count: Math.min(14, Math.max(1, count)), date }
}

const icon = (path: string) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
const calendar = icon('<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>')
const edit = icon('<path d="M3 21l5-1L21 7q1-1-4-4L4 16zm11-15 4 4"/>')
const close = icon('<path d="M6 6l12 12M6 18L18 6"/>')
const plus = icon('<path d="M4 12h16M12 4v16"/>')
const pin = icon('<path d="M20 10q0 4-8 12Q4 14 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.8"/>')
const tick = icon('<path d="M4 13l5 5L20 6" stroke-width="2.8"/>')
const bin = icon('<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>')
const logo = `<svg aria-hidden="true" viewBox="0 0 40 32"><circle fill="#f0804b" cx="26" cy="10" r="7"/><path fill="currentColor" d="M0 28L15 4l12 18 4-6 9 12H22l-7-12-7 12z"/></svg>Tripnote`

export function travel(opts: Options): string {
  const title = (opts.title?.trim() || '富士山漫游记')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
  const accent = /^#[0-9a-f]{6}$/i.test(opts.accent ?? '')
    ? opts.accent!
    : opts.dark
      ? '#91d9bd'
      : '#176353'
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(accent.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  const onAccent = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#0c2223' : '#fff'
  const defaults = itinerary(opts.prompt ?? '')
  return `<!doctype html>
<html lang="zh-CN" class="${opts.dark ? 'dark' : 'light'} ${opts.variant === 'B' ? 'cards' : 'line'}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
:root{--accent:${accent};--on-accent:${onAccent}}
${styles}
</style>
</head>
<body>
<main>
<header><div class="brand">${logo}</div>
<nav><button id="plan" aria-pressed="true">旅行日程</button><button id="pack" aria-pressed="false">行李清单</button></nav>
<button id="settings" aria-label="编辑旅行" title="编辑旅行">${edit}</button></header>
<div class="banner">${scenery}
<div class="title">
<div class="label">JAPAN <i></i> YAMANASHI</div>
<h1>${title}</h1>
<div class="dates">${calendar}<span id="range"></span><span id="duration"></span></div>
</div></div>
${spots}
<div id="warning" role="alert" hidden>浏览器存储不可用，刷新后更改可能丢失。</div>
<div class="tools"><div id="tabs"></div><button class="primary" id="add">${plus}<span>添加行程</span></button></div>
<div id="list"></div>
</main>
<dialog>
<form id="editor"><div class="row"><h2 id="heading"></h2><button type="button" id="close" aria-label="关闭">${close}</button></div>
<div id="fields"></div>
<div class="row"><button type="button" id="remove">${bin}删除</button><button class="primary" type="button" id="save">保存</button></div>
</form>
</dialog>
<script>
(() => {
const defaults = ${JSON.stringify(defaults)}
${runtime}
})()
</script>
</body></html>`
}

const styles = `
*{box-sizing:border-box}
:root{--paper:#fff;--ink:#192d2b;--sub:#6c7776;--edge:#e8ecea;--soft:#f4f7f6;--tone:color-mix(in srgb,var(--accent) 12%,var(--paper))}
.dark{color-scheme:dark;--paper:#13201e;--ink:#edf3ee;--sub:#a4b8af;--edge:#32403a;--soft:#22342e}
body{margin:0;color:var(--ink);background:var(--paper);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased}
button,input,select{font:inherit;color:inherit}
button{cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px;border:0;background:transparent;white-space:nowrap;padding:0;border-radius:8px;transition:background .16s,color .16s}
button:hover{background:var(--soft)}
button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
button svg,.dates svg,.meta svg{width:16px;height:16px;flex-shrink:0}
main{max-width:1130px;margin:auto;padding:0 clamp(20px,4.4vw,50px) 30px}
header,.brand,.row,nav,.dates,.tools,#tabs,.label,.item,.meta,.info,.day,.spot,.actions{display:flex;align-items:center}
header{height:clamp(55px,7.6vw,72px);gap:20px}
.brand{font:bold 23px Georgia,serif;font-style:italic;letter-spacing:-1px;gap:7px;color:var(--ink)}
.brand svg{width:34px;color:var(--accent)}
nav{margin-left:auto;gap:24px}
nav button{font-size:13px;color:var(--sub);font-weight:500;padding:7px 0;position:relative;border-radius:0}
nav button:hover{background:none;color:var(--ink)}
nav button[aria-pressed="true"]{color:var(--ink);font-weight:650}
nav button[aria-pressed="true"]::after{content:'';height:2px;background:var(--accent);position:absolute;bottom:0;left:16%;right:16%;border-radius:4px}
#settings,#close{width:32px;height:32px;border:1px solid var(--edge);color:var(--sub)}
.banner{position:relative;isolation:isolate;height:clamp(180px,26.6vw,300px);border-radius:17px;overflow:hidden;display:flex;align-items:center;color:#183c3b}
.landscape{position:absolute;z-index:-2;inset:0;width:100%;height:100%;display:block}
.title{position:relative;top:-12%;margin-left:5.6%;max-width:42%}
.label{font:600 clamp(9px,1.17vw,13px) Arial,sans-serif;gap:.9em;letter-spacing:.19em}
.label i{display:block;width:1.8em;height:1px;background:currentColor;opacity:.7}
h1{font:700 clamp(30px,4.8vw,56px)/1.2 'Songti SC','STSong','Noto Serif SC',serif;margin:.3em 0 .32em;letter-spacing:.045em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dates{gap:.55em;white-space:nowrap;font-size:clamp(11px,1.52vw,16px);font-weight:550;letter-spacing:.015em}
.dates svg{width:1.15em;height:1.15em}
#duration{border-left:1px solid #38594b70;margin-left:.35em;padding-left:.9em;line-height:1.1}
.tools{margin:12px 0 6px;justify-content:space-between;border-bottom:1px solid var(--edge);gap:10px}
#tabs{gap:clamp(18px,3vw,36px);overflow:auto;scrollbar-width:none}
#tabs::-webkit-scrollbar{display:none}
.day{gap:8px;padding:19px 2px;flex:none;font-size:15px;font-weight:650;position:relative;border-radius:0;color:var(--sub)}
.day span{font-size:12px;font-weight:450;font-variant-numeric:tabular-nums}
.day:hover{background:none;color:var(--ink)}
.day[aria-pressed=true]{color:color-mix(in srgb,var(--accent) 65%,var(--ink))}
.day[aria-pressed=true]::after{content:'';position:absolute;bottom:0;left:0;right:0;height:3px;background:var(--accent);border-radius:3px}
.primary{background:var(--accent);color:var(--on-accent);padding:8px 14px;font-size:13px;font-weight:550;flex-shrink:0}
.primary:hover{background:color-mix(in srgb,var(--accent) 90%,var(--ink))}
.item{position:relative;gap:16px;min-height:82px}
.item time{width:46px;flex-shrink:0;text-align:center;font-weight:600;font-variant-numeric:tabular-nums}
.track{position:relative;align-self:stretch;display:flex;align-items:center;justify-content:center;width:14px}
.track::before{content:'';width:1px;height:100%;position:absolute;background:var(--edge)}
.item:first-child .track::before,.item:last-child .track::before{height:50%}
.item:first-child .track::before{bottom:0}
.item:last-child .track::before{top:0}
.item:only-child .track::before{display:none}
.track::after{content:'';width:8px;height:8px;border-radius:50%;background:var(--paper);border:2px solid var(--accent);box-shadow:0 0 0 3px var(--paper);z-index:1}
.done .track::after{background:var(--accent)}
.info{flex:1;min-width:0;gap:15px;padding:13px 0}
.item+.item .info{border-top:1px solid var(--edge)}
.spot{gap:15px;min-width:0;flex:1;text-align:left;justify-content:flex-start}
.spot>svg{height:53px;width:76px;border-radius:9px}
.text{min-width:0;display:block;line-height:1.4}
.name{display:block;font-size:15px;font-weight:600;overflow:hidden;text-overflow:ellipsis}
.meta{gap:4px;margin-top:5px;font-size:12px;color:var(--sub)}
.meta svg{width:13px;height:13px}
.meta span{overflow:hidden;text-overflow:ellipsis}
.actions{color:var(--sub);gap:10px;flex-shrink:0}
.actions button{height:33px;width:33px}
.actions button:hover{color:var(--ink)}
.check::after,.check svg{height:21px;width:21px;border-radius:50%}
.check::after{content:'';box-sizing:border-box;border:1.5px solid #9aaba6}
.check:hover::after{border-color:var(--accent)}
.check svg{display:none;padding:4px;background:var(--accent);color:var(--on-accent)}
.done .check::after{display:none}
.done .check svg{display:block}
.done .name{color:var(--sub);text-decoration:line-through}
.cards .tools{border:0}
.cards .day{border-radius:10px;font-size:14px;padding:9px 12px}
.cards .day[aria-pressed=true]{background:var(--tone)}
.cards .day::after{display:none}
.cards #tabs{gap:6px}
.cards .tools{margin:20px 0}
.cards .itinerary{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(222px,100%),1fr));gap:18px}
.cards .itinerary .item{border-radius:16px;border:1px solid var(--edge);position:relative;display:block;overflow:hidden}
.cards .itinerary .track{display:none}
.cards .itinerary time{position:absolute;left:11px;top:10px;background:var(--paper);border-radius:99px;padding:4px 9px;width:auto;font-size:12px}
.cards .itinerary .info,.cards .itinerary .spot{display:block;padding:0;width:100%;border:0}
.cards .itinerary .spot>svg{width:100%;height:125px;border-radius:0;display:block}
.cards .itinerary .text{padding:13px 15px 0}
.cards .itinerary .actions{justify-content:flex-end;padding:3px 12px 9px}
.packing .item{min-height:60px}
.packing .info{gap:12px}
.packing .spot{padding:8px}
.summary{padding:20px 0;font-weight:600;white-space:nowrap}
.empty{padding:35px 0;color:var(--sub);text-align:center}
dialog{border:0;border-radius:18px;width:min(390px,92vw);color:var(--ink);background:var(--paper);box-shadow:0 12px 60px #10202124;padding:0}
dialog::backdrop{background:#071b2352}
form{padding:23px}
h2{font-size:18px;margin:0}
.row{justify-content:space-between}
#fields{display:grid;gap:12px;margin:20px 0}
label{font-size:13px;color:var(--sub);display:block;min-width:0}
input,select{display:block;color:var(--ink);width:100%;min-width:0;border:1px solid var(--edge);border-radius:9px;padding:9px 12px;background:var(--paper);margin-top:5px;height:40px;font-size:14px}
#save{margin-left:auto;padding:9px 24px}
#warning,#remove{font-size:13px;color:#cb563a}
#warning{padding-top:10px}
[hidden]{display:none!important}
@media(max-width:660px){
main{padding:0 16px 25px}
header{gap:15px}
.brand{font-size:20px}
.brand svg{width:29px}
nav{gap:14px}
nav button{font-size:12px}
.banner{height:clamp(174px,42vw,236px);border-radius:13px}
.landscape{width:146%;left:auto;right:-2%}
.banner::after{content:'';position:absolute;inset:0;z-index:-1;background:linear-gradient(0deg,#0e3438e8,transparent 65%)}
.title{color:white;max-width:88%;margin:0 0 18px 5%;top:0;align-self:flex-end}
.label{display:none}
h1{font-size:clamp(26px,5.8vw,34px);margin-bottom:6px}
.dates{font-size:12px}
#duration{border-color:#fff8}
.tools{gap:7px;margin:4px 0 0}
.day{padding:11px 3px;display:grid;gap:1px;font-size:14px}
#tabs{gap:15px}
.day span{font-size:11px}
.primary{padding:8px 10px;font-size:12px;gap:3px}
.item{gap:8px;min-height:73px}
.item time{font-size:12px;width:36px}
.track{width:10px}
.track::after{width:6px;height:6px}
.info{gap:4px}
.spot{gap:9px}
.spot>svg{width:54px;height:39px;border-radius:6px}
.name{font-size:14px}
.meta{font-size:11px;gap:2px;margin-top:3px}
.actions{gap:0}
.actions button{width:28px}
.actions button svg{width:14px;height:14px}
.check::after,.actions .check svg{width:19px;height:19px}
.cards .itinerary .spot>svg{height:142px}
}
@media(max-width:359px){
main{padding-inline:10px}
#tabs{gap:8px}
header,nav{gap:9px}
#settings{width:26px;height:26px}
}
`

const runtime = String.raw`
const $ = id => document.getElementById(id)
const key = 'tripnote.itinerary.v1'
const initial = {
  days: [
    [
      ['08:30', '搭乘富士回游号', '新宿站 → 河口湖站', 'train'],
      ['10:30', '新仓富士浅间神社', '富士吉田市 · 忠灵塔', 'temple'],
      ['12:30', '午餐 · 品尝乡土馎饦面', 'ほうとう不動 河口湖北本店', 'meal'],
      ['15:00', '河口湖畔骑行', '大石公园 · 湖畔步道', 'lake-view']
    ], [
      ['07:30', '湖边看日出', '精进湖 · 他手合滨', 'lake-view'],
      ['10:00', '探访忍野八海', '忍野村', 'temple'],
      ['12:00', '午餐 · 手打荞麦面', '忍野村', 'meal'],
      ['16:30', '山中湖散步', '长池亲水公园', 'lake-view']
    ], [
      ['09:00', '林间散步', '北口本宫富士浅间神社', 'temple'],
      ['11:30', '湖景咖啡与甜点', '河口湖站', 'meal'],
      ['14:15', '乘特急返程', '河口湖站 → 新宿站', 'train']
    ]
  ].map(items => items.map(([time,name,place,scene]) => ({time,name,place,scene}))),
  bags: ['护照与交通卡','相机与充电器','轻便雨具','步行鞋','防晒霜'].map(name=>({name}))
}
let data = initial
let day = 0
let packing = false
try {
  const stored = JSON.parse(localStorage.getItem(key))
  if (stored && Array.isArray(stored.days) && Array.isArray(stored.bags)) data = stored
} catch { $('warning').hidden = false }
const read = prop => data.source?.[prop] === defaults[prop] ? data.trip[prop] : defaults[prop]
defaults.title = document.title
const trip = {title:read('title'), count:read('count'), date:read('date')}
const icons = { pin:'${pin}', tick:'${tick}', edit:'${edit}', plus:'${plus}' }
const choices = {'lake-view':'风景',train:'交通',meal:'餐饮',temple:'景点'}
const date = n => {
  const d = new Date(trip.date+'T12:00:00')
  d.setDate(d.getDate()+n)
  return d
}
const monthDay = d => (d.getMonth()+1)+'月'+d.getDate()+'日'
const tabDate = d => (d.getMonth()+1)+'.'+d.getDate()+' 周'+'日一二三四五六'[d.getDay()]
const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const items = () => packing ? data.bags : data.days[day] ??= []
function draw() {
  day = Math.min(day,trip.count-1)
  document.querySelector('h1').textContent = trip.title
  $('range').textContent = date(0).getFullYear()+'年'+monthDay(date(0))+(trip.count > 1 ? ' – '+monthDay(date(trip.count-1)) : '')
  $('duration').textContent = trip.count+' 天'
  $('plan').setAttribute('aria-pressed',!packing)
  $('pack').setAttribute('aria-pressed',packing)
  $('add').innerHTML = icons.plus + (packing?'添加物品':'添加行程')
  $('tabs').innerHTML = packing
    ? '<div class="summary">已准备 '+data.bags.filter(x=>x.done).length+' / '+data.bags.length+' 件物品</div>'
    : Array.from({length:trip.count},(_,i)=>'<button class="day" aria-pressed="'+(day===i)+'" data-day="'+i+'">Day '+(i+1)+'<span>'+tabDate(date(i))+'</span></button>').join('')
  $('tabs').querySelectorAll('button').forEach(b=>b.onclick=()=>{day = +b.dataset.day; draw()})
  const active = $('tabs').querySelector('[aria-pressed=true]')
  if (active) {
    const tabs = $('tabs')
    const x = active.getBoundingClientRect().left-tabs.getBoundingClientRect().left
    if (x<0 || x+active.offsetWidth>tabs.clientWidth) tabs.scrollLeft += x+(active.offsetWidth-tabs.clientWidth)/2
  }
  $('list').className = packing ? 'packing' : 'itinerary'
  $('list').innerHTML = items().map((a,i)=>{
    const name = escape(a.name)
    const scene = Object.hasOwn(choices,a.scene) ? a.scene : 'lake-view'
    const picture = '<svg aria-hidden="true" viewBox="0 0 100 70" preserveAspectRatio="xMidYMid slice"><use href="#'+scene+'"/></svg>'
    const subtitle = a.place ? '<span class="meta">'+icons.pin+'<span>'+escape(a.place)+'</span></span>' : ''
    return '<div class="item'+(a.done?' done':'')+'" data-i="'+i+'">'
      +(packing?'':'<time>'+escape(a.time)+'</time><div class="track"></div>')
      +'<div class="info"><button class="spot" title="编辑 '+name+'">'+(packing?'':picture)
      +'<span class="text"><span class="name">'+name+'</span>'+subtitle+'</span></button>'
      +'<div class="actions"><button class="edit" aria-label="编辑 '+name+'" title="编辑">'+icons.edit+'</button>'
      +'<button class="check" aria-label="'+(packing?'准备':'打卡')+' '+name+'" title="'+(a.done?'撤销':packing?'已准备':'打卡')+'" aria-pressed="'+Boolean(a.done)+'">'+icons.tick+'</button></div></div></div>'
  }).join('') || '<div class="empty">'+(packing?'还没有要带的物品。':'今天还没有安排，添加第一站吧。')+'</div>'
}
function save() {
  data.source = defaults
  data.trip = trip
  try { localStorage.setItem(key,JSON.stringify(data)); $('warning').hidden = true }
  catch { $('warning').hidden = false }
  draw()
}
function openEditor(index,settings = false) {
  const item = items()[index]
  const fields = $('fields')
  const dialog = document.querySelector('dialog')
  const noun = settings?'旅行':packing?'物品':'行程'
  $('heading').textContent = (item||settings?'编辑':'添加')+noun
  fields.innerHTML = ''
  function input(label, name, value, type='text') {
    const field = document.createElement('label')
    field.textContent = label
    const node = document.createElement('input')
    node.name = name
    node.type = type
    node.value = value
    node.required = name !== 'place'
    if(type==='text') {node.maxLength = 60;node.pattern='.*\\S.*'}
    if(type==='number') {node.min=1;node.max=14}
    if(type==='date'){node.min='2000-01-01';node.max='2099-12-31'}
    field.append(node)
    fields.append(field)
  }
  if (settings) {
    input('旅行名称','title',trip.title)
    input('出发日期','date',trip.date,'date')
    input('旅行天数（1–14 天）','count',trip.count,'number')
  } else {
    input(noun+'名称','name',item?.name || '')
    if (!packing) {
      input('开始时间','time',item?.time || '09:00','time')
      input('地点（可选）','place',item?.place || '')
      const label = document.createElement('label')
      label.textContent='类型'
      const select = document.createElement('select')
      select.name='scene'
      Object.entries(choices).forEach(([value,text])=>select.add(new Option(text,value)))
      select.value=item?.scene||'lake-view'
      label.append(select)
      fields.append(label)
    }
  }
  $('remove').hidden = !item || settings
  $('remove').innerHTML = '${bin}删除'
  $('remove').onclick = ()=>{
    $('remove').textContent = '确认删除？'
    $('remove').onclick = ()=>{ items().splice(index,1); dialog.close();save() }
  }
  $('editor').onkeydown = event => {
    if(event.key === 'Enter' && !event.isComposing && event.target.tagName === 'INPUT') {
      event.preventDefault()
      $('save').click()
    }
  }
  $('save').onclick = ()=>{
    if (!$('editor').reportValidity()) return
    const entry = Object.fromEntries(new FormData($('editor')))
    if(settings) Object.assign(trip,entry,{title:entry.title.trim(), count:+entry.count})
    else {
      entry.name = entry.name.trim()
      if(item) Object.assign(item,entry)
      else items().push(entry)
      if(!packing) items().sort((a,b)=>a.time.localeCompare(b.time))
    }
    dialog.close()
    save()
  }
  dialog.showModal()
  fields.querySelector('input').focus()
}
$('close').onclick = ()=>document.querySelector('dialog').close()
$('list').onclick = event => {
  const button = event.target.closest('button')
  if (!button) return
  const index = Number(button.closest('.item').dataset.i)
  if(button.classList.contains('check')){
    const item = items()[index]
    item.done = !item.done
    save()
  } else openEditor(index)
}
$('add').onclick = ()=>openEditor(-1)
$('settings').onclick = ()=>openEditor(-1,true)
$('pack').onclick = ()=>{ packing = true; draw() }
$('plan').onclick = ()=>{ packing = false; draw() }
draw()
`
