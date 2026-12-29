import type { Options } from './model'

// All illustrations use the same 96-unit canvas, from the wheel to the collection.
const cup = {
  name: '热可可',
  art: `<path d="M18-13C52-27 48 19 16 18L18 9Q40 6 32-5L21-3Z" fill="#ffc75e"/>
  <path d="M-32-14Q-36 33-9 34H5Q28 31 24-14" fill="#dd5242"/>
  <ellipse cx="-4" cy="-14" rx="28" ry="8" fill="#fff3d0"/>
  <path d="M-26-12Q-4-20 18-12Q0-4-26-12" fill="#733820" stroke="none"/>
  <path d="M-16-14q-8-7 4-9q7-15 11-5q14-6 13 8l-2 6Z" fill="#fff6df"/>
  <path d="M-11 9q1-8 7-2q9-7 9 2q0 5-9 10q-9-6-7-10" fill="#ffdc89" stroke="none"/>
  <path d="M-25-2Q-25 14-19 20M-10-31Q-16-37-11-41M5-30Q0-34 5-40" fill="none" stroke="#ffbd92" stroke-width="4"/>`,
}
const star = {
  name: '许愿星',
  art: `<path d="M-4-36Q0-43 5-35L14-13L35-10Q44-9 36-1L21 14L24 33Q25 41 17 37L0 27L-21 36Q-29 39-26 30L-21 12L-36-4Q-42-12-32-13L-14-15Z" fill="#ed9627"/>
  <path d="M-3-37Q0-42 4-35L13-14L35-10L17 7L19 30L0 21L-21 31L-17 9L-37-9L-13-13Z" fill="#ffd76e" stroke="none"/>
  <path d="M-7-15L-2-27M-9 0v3M8 0v3M-3 8q3 4 7 0" fill="none"/>
  <path d="M-13 8h-3M13 8h3" stroke="#db6d46" stroke-width="4"/>`,
}
const parcel = {
  name: '惊喜礼盒',
  art: `<path d="M-32-8H33V34Q2 37-31 34Z" fill="#218166"/>
  <path d="M-30-5L31 2V-8H-30Z" fill="#105340" stroke="none"/>
  <path d="M-37-21H36V-6L-36-5Z" fill="#46ab83"/>
  <path d="M-7-20H7V35H-7Z" fill="#ffce62"/>
  <path d="M-1-21Q-25-54-31-31Q-32-20-1-21M1-21Q18-51 27-35Q36-22 1-21Z" fill="#ffce62"/>
  <path d="M-21-31Q-10-28-4-21M5-21Q13-31 20-30M-28-15H-15" fill="none"/>
  <rect x="-7" y="-28" width="14" height="10" rx="4" fill="#f69c34"/>
  <path d="M-22 3v21M-17 26h1" stroke="#9adab3" stroke-width="4"/>`,
}
const bell = {
  name: '金铃铛',
  art: `<g transform="rotate(14)">
  <circle cy="29" r="10" fill="#ce7425"/>
  <path d="M-31 22C-19 1-29-22-3-24Q24-26 22 5L31 22Z" fill="#ffce53"/>
  <path d="M5-20Q15-15 14 11L20 22H30L22 5Q22-17 5-20" fill="#ea8e24" stroke="none"/>
  <rect x="-34" y="17" width="68" height="11" rx="5" fill="#f6b639"/>
  <path d="M-16 3Q-15-8-9-11M-23 22h11" fill="none" stroke="#fff0a3" stroke-width="5"/>
  <path d="M0-27Q-27-48-26-26Q-32-13 0-24Q27-12 24-30Q21-44 0-27" fill="#e64b38"/>
  <circle cy="-26" r="7" fill="#ff8061"/></g>`,
}
const stocking = {
  name: '暖暖袜',
  art: `<g transform="rotate(13)">
  <path d="M-11-30L26-29L28 14Q28 37-5 37H-24Q-44 34-35 15Q-31 6-11 3Z" fill="#df4436"/>
  <path d="M-33 12Q-17 15-19 36Q-46 35-33 12M26 10Q7 11 11 34Q31 30 26 10" fill="#fff1c8"/>
  <rect x="-17" y="-37" width="49" height="19" rx="7" fill="#fffcf2"/>
  <path d="M-10-8L-3-3L3-8L10-3L17-8L26-3M-14 10L-6 14" fill="none" stroke="#ffcf61" stroke-width="5"/></g>`,
}
const pine = {
  name: '小松树',
  art: `<path d="M-7 18H7V40H-7Z" fill="#be7439"/>
  <path d="M0-37L23-8H16L30 11H21L38 30Q5 34-37 29L-21 9H-30L-14-9H-23Z" fill="#328463"/>
  <path d="M-16-8Q-4 6 18-9M-24 10Q-9 24 23 7" fill="none" stroke="#ffda71" stroke-width="4"/>
  <path d="M0-45L4-38L12-37L6-31L8-23L0-27L-9-23L-7-31L-12-37L-4-38Z" fill="#ffd571"/>
  <g fill="#ef6244"><circle cx="-4" cy="-6" r="4"/><circle cx="12" cy="11" r="5"/><circle cx="-18" cy="22" r="5"/></g>`,
}
const snowman = {
  name: '小雪人',
  art: `<path d="M-15 19L-39-2M16 19L38-4M-32 4L-30-6M31 3L40 4" fill="none" stroke-width="4"/>
  <ellipse cy="19" rx="26" ry="22" fill="#fdfbf1"/>
  <circle cy="-10" r="20" fill="#fffdf6"/>
  <path d="M-22-17L-20-24Q-12-47 16-33L25-21Q12-27 10-21L19-14Z" fill="#e1553b"/>
  <path d="M-23-15Q-26-23-18-24L16-22Q24-20 20-12L-21-11Z" fill="#fff4cb"/>
  <circle cx="26" cy="-24" r="6" fill="#fff4cb"/>
  <path d="M-8-5v1M7-5v1M0 24v1M0 33v1" stroke-width="4"/>
  <path d="M0-3L13 1L0 3Z" fill="#ee8a2b" stroke-width="1"/>
  <path d="M-17 5Q2 12 18 6L19 15L27 26L16 30L9 17L-18 15Q-23 10-17 5Z" fill="#228769"/>`,
}
const candy = {
  name: '糖果杖',
  art: `<g transform="rotate(28)">
  <path d="M-7 35V-16C-7-33 18-33 18-16" fill="none" stroke-width="21"/>
  <path d="M-7 35V-16C-7-33 18-33 18-16" fill="none" stroke="#fff8df" stroke-width="15"/>
  <path d="M-14 29L0 22M-14 13L0 6M-14-3L0-10M-11-26L0-21M3-35L5-21M22-27L12-20" stroke="#ed5348" stroke-width="7" stroke-linecap="butt"/>
  <path d="M-7 3Q-33-13-30 4Q-35 24-7 4Q16 19 14 4Q18-16-7 3" fill="#2d896d"/>
  <circle cx="-7" cy="4" r="6" fill="#ffc754"/></g>`,
}
const cake = {
  name: '小蛋糕',
  art: `<path d="M-32-4L-22 35Q0 39 22 35L32-4Z" fill="#ed9775"/>
  <path d="M-15 6L-12 29M0 6V30M15 6L12 29" stroke="#ffd576" stroke-width="5"/>
  <path d="M-29-15Q-22-34 0-30Q28-29 30-12Q45 4 21 8L13 4Q0 16-12 4Q-22 16-35 3Q-40-6-29-15" fill="#fff8eb"/>
  <path d="M0-32Q5-42 12-43" fill="none"/><circle cy="-28" r="9" fill="#e35549"/>
  <path d="M-19-13L-15-10M14-13L21-15M-2-5L3-8" stroke="#c486bc" stroke-width="4"/>`,
}
const balloon = {
  name: '彩气球',
  art: `<path d="M-10 42Q6 33-1 18M-24 12Q-18 33 1 32M24 13Q23 26-1 30" fill="none"/>
  <ellipse cx="-22" cy="-6" rx="17" ry="21" fill="#319e85"/>
  <ellipse cx="22" cy="-7" rx="17" ry="22" fill="#ffcc64"/>
  <path d="M-5 16Q-27-1-19-26Q-1-56 18-26Q27-3 5 16L8 21H-8Z" fill="#ef665c"/>
  <path d="M-11-15Q-12-22-5-26" fill="none" stroke="#ffeac8" stroke-width="5"/>`,
}
const flower = {
  name: '向日葵',
  art: `<path d="M0 10V40M0 35Q-26 39-28 17Q-10 12 0 35M0 35Q24 36 28 20Q9 16 0 35" fill="#46a573"/>
  ${Array.from({ length: 8 }, (_, i) => `<ellipse cy="-30" rx="11" ry="14" transform="rotate(${i * 45} 0 -10)" fill="#ffbf4b"/>`).join('')}
  <circle cy="-10" r="14" fill="#8d5422"/><path d="M-6-11h1M5-11h1" stroke="#ffcc62" stroke-width="4"/>`,
}
const sweet = {
  name: '水果糖',
  art: `<g transform="rotate(-24)"><path d="M-20 0L-40-18L-41 14L-21 6M20 0L41-16V21L22 8" fill="#ffcb60"/>
  <rect x="-24" y="-19" width="48" height="40" rx="14" fill="#f17286"/>
  <path d="M-8-17L-16 15M6-17L-4 19M19-12L10 17" stroke="#ffefcb" stroke-width="7" stroke-linecap="butt"/></g>`,
}

function ring(count: number, shape: string) {
  return Array.from(
    { length: count },
    (_, i) => `<g transform="rotate(${(360 * i) / count} 280 280)">${shape}</g>`,
  ).join('')
}

function wheel(gifts: (typeof cup)[], winter: boolean) {
  const colors = ['#fff1cd', winter ? '#abd6bd' : '#c8c0eb', '#fff1cd', '#f7b098']
  const definitions = gifts
    .map(
      ({ art }, i) =>
        `<symbol id="item-${i}" viewBox="-48 -48 96 96"><g stroke="#582e1e" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">${art}</g></symbol>`,
    )
    .join('')
  const sectors = gifts
    .map(
      ({ name }, i) => `
    <g transform="rotate(${45 * i} 280 280)">
      <path d="M280 280L193.9 72.13A225 225 0 0 1 366.1 72.13Z" fill="${colors[i % colors.length]}" stroke="#c4935a" stroke-width="1.6"/>
      <use href="#item-${i}" x="237" y="71" width="86" height="86"/>
      <text x="280" y="184" text-anchor="middle" font-size="18" font-weight="700" fill="#593729">${name}</text>
    </g>`,
    )
    .join('')
  const center = winter
    ? ring(
        6,
        '<path d="M280 249V280M272 254L280 262L288 254" stroke="#ffeca1" stroke-linejoin="round" fill="none" stroke-width="4.5" stroke-linecap="round"/>',
      )
    : '<use href="#item-2" x="240" y="240" width="80" height="80"/>'
  return `<svg class="dial" viewBox="0 0 560 560" role="img" aria-label="转盘上的礼物有${gifts.map((g) => g.name).join('、')}">
  <defs>
    ${definitions}
    <linearGradient id="gold" x2=".15" y2="1">
      <stop stop-color="#fff5be"/><stop offset=".36" stop-color="#e4a246"/><stop offset=".66" stop-color="#ffdc84"/><stop offset="1" stop-color="#ac622b"/>
    </linearGradient>
    <linearGradient id="red" x2=".4" y2="1"><stop stop-color="#f0644b"/><stop offset="1" stop-color="#94271d"/></linearGradient>
  </defs>
  <circle cx="280" cy="287" r="260" fill="#703528" stroke="#623123" stroke-width="3"/>
  <circle cx="280" cy="280" r="260" fill="url(#gold)"/>
  <circle cx="280" cy="280" r="251" fill="#b53f2b" stroke="#7c2c22" stroke-width="3"/>
  ${ring(32, '<circle cx="280" cy="42" r="7" fill="#772419"/><circle cx="280" cy="40" r="6.5" fill="#ffeb9d"/><circle cx="278" cy="38" r="3" fill="#fffcec"/>')}
  <g id="wheel" style="transform-origin:280px 280px">${sectors}</g>
  <circle cx="280" cy="280" r="225" fill="none" stroke="url(#gold)" stroke-width="6"/>
  <circle cx="280" cy="280" r="217" fill="none" stroke="#874d28" stroke-opacity=".6" stroke-width="2" stroke-dasharray="3 7"/>
  <circle cx="280" cy="285" r="65" fill="#5d311f" opacity=".4"/>
  <circle cx="280" cy="280" r="64" fill="url(#gold)" stroke="#97501f" stroke-width="2"/>
  <circle cx="280" cy="280" r="53" fill="url(#red)" stroke="#fff0a7" stroke-width="3"/>
  <circle cx="280" cy="280" r="44" fill="none" stroke="#ffcb70" stroke-dasharray="2 6" stroke-width="2"/>
  ${center}
  <path d="M258 44Q249 8 280 8Q311 8 302 44L280 86Z" fill="#351509" opacity=".25"/>
  <path d="M258 39Q249 4 280 4Q311 4 302 39L280 79Z" fill="url(#red)" stroke="#743524" stroke-width="3" stroke-linejoin="round"/>
  <path d="M261 35Q253 7 280 7Q307 7 299 35L280 71Z" fill="none" stroke="#ffda83" stroke-width="3"/>
  <circle cx="280" cy="27" r="10" fill="url(#gold)"/>
</svg>`
}

// A pair of illuminated garlands frames the wheel without obscuring the pointer.
function garland(winter: boolean, centered: boolean) {
  const branch = winter
    ? Array.from(
        { length: 12 },
        (_, i) =>
          `<g transform="translate(${i * 11} ${i * 5}) rotate(${i * 2})"><path d="M0 0Q8 12 3 32Q-8 12 0 0M0 0Q14-6 22-23Q5-15 0 0" fill="${i % 2 ? '#3c926a' : '#21644a'}"/><path d="M0 0L3 20M0 0L15-16" stroke="#97ae67" fill="none"/></g>`,
      ).join('')
    : '<path d="M10 6L15 40L36 21M48 26L57 58L78 37M87 43L98 81L121 57" fill="#f08575" stroke="#ffce64" stroke-width="2"/>'
  const edge = `<path d="M-10 0Q119 74 255 87" fill="none" stroke="#cfad61" stroke-width="2"/>${branch}
  <g stroke="#f8d278" stroke-width="1.7"><path d="M86 42V135M163 69V102M209 81V135"/>
  <circle cx="86" cy="156" r="23" fill="#e35a48"/><path d="M65 150Q86 162 107 150M65 159Q86 171 107 159" fill="none" stroke="#ffd275" stroke-width="4"/>
  <path d="M163 99L169 112L183 114L172 124L175 138L163 130L151 138L154 124L143 114L157 112Z" fill="#ffd277"/>
  <circle cx="209" cy="145" r="11" fill="#f9ba52"/></g>`
  const art = centered ? edge : `<g transform="scale(.64)">${edge}</g>`
  return `<svg class="garland" viewBox="0 0 1100 230" aria-hidden="true">${art}<g transform="translate(1100 0) scale(-1 1)">${art}</g></svg>`
}

const icons = {
  gift: 'M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8C5 8 3 3 7 3C10 3 12 8 12 8S14 3 17 3C21 3 19 8 12 8Z',
  calendar: 'M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3ZM3 10h18M8 3v4M16 3v4M8.5 15l2.5 2.5 5-5',
  close: 'M6 6l12 12M18 6L6 18',
  turn: 'M4 12a8 8 0 1 1 2.3 5.7M4 5v7h7M12 9v6M9 12h6',
}
function icon(name: keyof typeof icons) {
  return `<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}"/></svg>`
}

function allowance(request: string, pattern: RegExp, fallback: number) {
  const value = [...request.matchAll(pattern)].at(-1)?.[1]
  if (!value) return fallback
  return Number(value) || '一二三四五六七八九十'.indexOf(value.replace('两', '二')) + 1 || fallback
}

export function draw(opts: Options): string {
  const request = [opts.title, opts.prompt].join(' ')
  const winter = /圣诞|christmas|xmas/i.test(request)
  const event = winter
    ? '圣诞'
    : (request.match(/跨年|春节|新春|新年|元旦|生日|中秋|七夕|元宵|年会|国庆|节日/)?.[0] ?? '节日')
  const title = opts.title?.trim() || event + '幸运转盘'
  const safeTitle = title.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const daily = allowance(
    request,
    /(?:每天|每日|一天|每人|抽奖次数)[每人可免费能有初始送给获得抽奖取限最多为共次改成设置\s：:]{0,12}(\d{1,2}|[一二两三四五六七八九十])\s*次/g,
    3,
  )
  const bonus = allowance(
    request,
    /签到[后加可获再额外增加得赠送抽奖取\s+]{0,12}(\d{1,2}|[一二两三四五六七八九十])\s*次/g,
    1,
  )
  const gifts = winter
    ? [stocking, cup, star, pine, snowman, candy, parcel, bell]
    : [cake, cup, star, balloon, flower, sweet, parcel, bell]
  const dark = opts.dark ?? opts.variant === 'A'
  const paper = dark ? (winter ? '#103c32' : '#292345') : winter ? '#faf0db' : '#fff4e9'
  const ink = dark ? '#fff5dc' : winter ? '#174137' : '#49264b'
  const accent =
    opts.accent && /^#[0-9a-f]{6}$/i.test(opts.accent)
      ? opts.accent
      : dark
        ? '#ffdb8c'
        : winter
          ? '#b43b2b'
          : '#844496'
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(accent.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  const on = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000' : '#fff'
  const close = `<button class="close" aria-label="关闭">${icon('close')}</button>`
  return `<!doctype html>
<html lang="zh-CN" class="${opts.variant === 'B' ? 'center' : 'split'}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safeTitle}</title>
<style>
:root{--paper:${paper};--ink:${ink};--accent:${accent};--on-accent:${on};color-scheme:${dark ? 'dark' : 'light'}}
${styles}
</style></head>
<body>
<header>
  <div class="brand">${icon('gift')}星光礼物社</div>
  <nav>
    <button id="checkin">${icon('calendar')}<span>每日签到</span><b aria-hidden="true">+${bonus}</b></button>
    <button id="history">${icon('gift')}礼物记录</button>
  </nav>
</header>
<main>
  ${garland(winter, opts.variant === 'B')}
  <div class="intro">
    <div class="label" aria-hidden="true">✦　${winter ? 'WINTER WISHES' : 'A LITTLE SURPRISE'}　✦</div>
    <h1 class="${title.length > 7 ? 'long' : ''}">${safeTitle}</h1>
    <p>转一圈，收下${winter ? '冬夜里' : '今天'}的小惊喜。</p>
  </div>
  <div class="stage"><button id="turnDial" aria-label="转动幸运转盘">${wheel(gifts, winter)}</button></div>
  <div class="actions">
    <div class="turns">今日剩余 <strong id="remaining" aria-live="polite">${daily}</strong> 次</div>
    <button id="spin">${icon('turn')}<span>开始抽奖</span></button>
    <p id="status" role="status"></p>
  </div>
</main>
<footer><span id="notice">虚拟礼物仅供收藏，不可兑换 · 记录保存在本机</span></footer>
<dialog id="result" aria-labelledby="prizeName">
  ${close}
  <p>你收到了</p>
  <div class="reward"><svg viewBox="0 0 96 96" aria-hidden="true"><use id="prizeArt" width="96" height="96"/></svg></div>
  <h2 id="prizeName"></h2>
  <p>已收入你的礼物记录</p>
  <button id="again">再抽一次</button>
  <button id="viewGifts">查看礼物记录</button>
</dialog>
<dialog id="prizes" aria-labelledby="collection">
  ${close}
  <h2 id="collection">礼物记录</h2>
  <p id="total"></p>
  <ol id="records"></ol>
</dialog>
<script>
const gifts = ${JSON.stringify(gifts.map((g) => g.name))};
const daily = ${daily}, bonus = ${bonus}, key = 'forma.draw.${winter ? 'winter' : 'party'}.v1';
${runtime}
</script>
</body>
</html>`
}

const styles = `
*{box-sizing:border-box}
:root{
  --sub:color-mix(in srgb,var(--ink) 76%,var(--paper));
  --edge:color-mix(in srgb,var(--ink) 22%,var(--paper));
  --gold:color-mix(in srgb,var(--accent) 40%,var(--ink));
}
body{
  margin:0;min-height:100vh;min-height:100svh;display:flex;flex-direction:column;isolation:isolate;
  padding-bottom:var(--forma-editor-inset,0px);
  color:var(--ink);background:var(--paper);font:14px/1.5 system-ui,"PingFang SC","Microsoft Yahei",sans-serif;
}
body::before{
  content:"";position:fixed;inset:0;pointer-events:none;z-index:-1;
  background:radial-gradient(ellipse at 58% 38%,color-mix(in srgb,var(--accent) 10%,transparent),transparent 67%),
    radial-gradient(circle at 92% 22%,var(--edge) 1px,transparent 2px) 0 0/74px 93px,
    radial-gradient(circle at 6% 64%,var(--edge) .8px,transparent 1.5px) 0 0/89px 79px;
}
h1,h2,p,ol{margin:0}
button{
  display:inline-flex;align-items:center;justify-content:center;gap:7px;
  border:0;background:transparent;color:inherit;font:inherit;font-weight:600;
  padding:0;white-space:nowrap;cursor:pointer;border-radius:50px;
  transition:background-color .16s,transform .16s,filter .16s;
}
button:hover:enabled{filter:brightness(1.07);transform:translateY(-1px)}
button:active:enabled{transform:translateY(2px)}
button:focus-visible{outline:3px solid var(--ink);outline-offset:3px}
button:disabled{opacity:.7;cursor:default}
header,.brand,nav{display:flex;align-items:center;gap:10px}
header{
  width:min(92%,1150px);margin:auto;min-height:76px;justify-content:space-between;
  border-bottom:1px solid var(--edge);
}
.brand{font:bold 18px Georgia,"Songti SC",serif;letter-spacing:1px}
.brand svg{width:30px;height:30px;color:var(--gold)}
nav button{font-size:13px;min-height:38px;padding:0 14px;border:1px solid var(--edge)}
nav button:hover:enabled{background:color-mix(in srgb,var(--ink) 7%,transparent)}
nav b{font-size:12px;color:var(--gold)}
main{
  width:min(100%,1160px);margin:auto;position:relative;
  display:grid;align-content:center;align-items:center;flex:1;
  padding:36px 3% 20px 7%;grid-template-columns:43% minmax(0,1fr);
  grid-template-areas:"intro stage" "actions stage";
}
.garland{position:absolute;inset:0 0 auto;width:100%;z-index:-1;pointer-events:none}
.intro{grid-area:intro;align-self:end;padding-top:34px}
.label{color:var(--gold);font:600 12px/1.2 Georgia,serif;letter-spacing:3px}
h1{
  font:bold clamp(36px,5.45vw,64px)/1.27 Georgia,"Songti SC",STSong,"SimSun",serif;
  margin:16px 0 10px;letter-spacing:.015em;text-wrap:balance;overflow-wrap:anywhere;
}
h1.long{font-size:clamp(28px,4.2vw,48px)}
p{color:var(--sub)}
.intro p{font-size:clamp(14px,1.6vw,17px);letter-spacing:1px}
.stage{
  grid-area:stage;position:relative;width:100%;max-width:clamp(355px,100svh - 185px - var(--forma-editor-inset,0px),580px);justify-self:center;
  background:radial-gradient(circle, #f9a62f45,transparent 69%);
}
#turnDial{width:100%;display:block;border-radius:50%;opacity:1}
.dial{width:100%;display:block;filter:drop-shadow(0 16px 15px #1c0d0833)}
.stage::before,.stage::after{position:absolute;content:"✦";font-size:clamp(24px,4vw,48px);color:var(--gold);line-height:1;z-index:1}
.stage::before{left:5%;top:14%}
.stage::after{right:4%;bottom:16%;font-size:30px}
.actions{grid-area:actions;align-self:start;padding:24px 0 36px}
.turns{font-size:15px;letter-spacing:1px;line-height:30px}
#remaining{font:700 24px Georgia,serif;color:var(--gold);padding:0 4px}
#spin,#again{
  background:var(--accent);color:var(--on-accent);font-size:17px;
  font-weight:700;height:52px;width:min(100%,255px);margin:14px 0;gap:10px;letter-spacing:1px;
  box-shadow:0 4px color-mix(in srgb,var(--accent) 65%,black),0 10px 26px #1908061e;
}
#spin svg{width:22px;height:22px}
#status{font-size:13px;min-height:20px}
footer{padding:12px 14px 20px;text-align:center;color:var(--sub);font-size:12px}
dialog{
  text-align:center;position:fixed;color:var(--ink);background:var(--paper);width:min(360px,90vw);
  border:1px solid var(--edge);border-radius:24px;padding:32px 24px 24px;
  box-shadow:0 24px 96px #160d084a;max-height:88svh;overflow:auto
}
dialog::backdrop{background:#09071088;backdrop-filter:blur(5px)}
.close{position:absolute;right:12px;top:12px;width:34px;height:34px}
.close:hover{background:var(--edge)}
.reward{
  margin:12px auto 16px;display:grid;place-items:center;width:130px;height:130px;
  border-radius:50%;background:#fff0ca;border:2px solid #e0b062;box-shadow:0 0 0 5px #deab4a30;
}
.reward svg{width:96px;height:96px}
h2{font:bold 25px/1.5 Georgia,"Songti SC",serif;margin-bottom:4px}
#again{display:flex;margin:24px auto 12px;font-size:15px;height:44px}
#viewGifts{font-size:13px;height:32px}
#records{list-style:none;margin-top:16px;padding:0;max-height:54vh;overflow:auto}
#records li{display:flex;align-items:center;gap:12px;min-height:64px;border-top:1px solid var(--edge)}
#records svg{width:42px;height:42px;padding:3px;background:#fff1cf;border-radius:50%}
#records time{margin-left:auto;font-size:12px;color:var(--sub)}
.center main{grid-template-columns:minmax(0,1fr);grid-template-areas:"intro" "stage" "actions";text-align:center;padding:22px 14px}
.center .intro{padding-top:0}
.center h1{font-size:clamp(30px,4.2vw,44px);margin:7px 0 4px}
.center .intro p{font-size:14px}
.center .stage{width:min(100%,clamp(320px,53vh,480px));margin:10px auto}
.center .actions{padding:0}
.center #spin{margin:8px auto 12px;height:48px}
@media(max-width:740px){
  header{width:92%;gap:5px;min-height:62px}
  .brand{font-size:15px;gap:5px;letter-spacing:0}
  .brand svg{width:22px;height:22px}
  nav{gap:6px}
  nav button{gap:4px;min-height:34px;font-size:12px;padding:0 10px}
  nav svg{width:15px;height:15px}
  .split main,.center main{
    grid-template-columns:minmax(0,1fr);grid-template-areas:"intro" "stage" "actions";
    text-align:center;padding:25px 10px 8px;
  }
  .garland{width:100%;top:0}
  .intro{padding:0}
  .label{font-size:10px;letter-spacing:2px}
  .intro h1,.center .intro h1{font-size:clamp(30px,9vw,42px);margin:9px 0 4px}
  .intro h1.long,.center .intro h1.long{font-size:28px}
  .intro p,.center .intro p{font-size:13px}
  .stage,.center .stage{width:min(100%,clamp(255px,100svh - 364px - var(--forma-editor-inset,0px),405px));margin:10px auto}
  .actions{padding:0}
  #spin,.center #spin{height:47px;margin:8px auto 13px;width:min(76%,280px);font-size:16px}
  footer{font-size:11px;padding:10px 10px 16px}
}
@media(max-width:359px){nav button{padding:0 8px}nav svg{display:none}.brand{font-size:14px}}
@media(prefers-reduced-motion:reduce){button{transition:none}}
`

const runtime = `
const $ = id => document.getElementById(id);
const wheel = $('wheel'), spin = $('spin'), checkin = $('checkin');
const result = $('result'), prizes = $('prizes'), historyButton = $('history');
const number = n => String(n).padStart(2, '0');
const today = () => {
  const d = new Date();
  return [d.getFullYear(),number(d.getMonth()+1),number(d.getDate())].join('-');
};
let persistent = true;
function offline() {
  persistent = false;
  $('notice').textContent = '虚拟礼物不可兑换 · 无法保存到本机，刷新后进度会丢失';
}
function restore() {
  const empty = { day:today(), signed:false, used:0, items:[] };
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return empty;
    const saved = JSON.parse(raw);
    if (typeof saved.day !== 'string' || typeof saved.signed !== 'boolean' ||
        !Number.isSafeInteger(saved.used) || saved.used < 0 || !Array.isArray(saved.items) ||
        !saved.items.every(item => item && Number.isInteger(item.index) && gifts[item.index] &&
          Number.isSafeInteger(item.at) && item.at >= 0 && item.at <= 8640000000000000)) {
      throw Error();
    }
    return saved;
  } catch {
    offline();
    return empty;
  }
}
const state = restore();
function save() {
  if (!persistent) return;
  try { localStorage.setItem(key, JSON.stringify(state)); }
  catch { offline(); }
}
function remaining() {
  return Math.max(0,daily + (state.signed ? bonus : 0) - state.used);
}
let running = false;
function render() {
  const left = remaining();
  $('remaining').textContent = String(left);
  spin.disabled = running || !left;
  $('turnDial').disabled = spin.disabled;
  spin.querySelector('span').textContent = running ? '转动中…' : left ? '开始抽奖' : '今日次数已用完';
  checkin.disabled = state.signed || running;
  checkin.querySelector('span').textContent = state.signed ? '已签到' : '每日签到';
  checkin.querySelector('b').hidden = state.signed;
  historyButton.disabled = running;
  $('status').textContent = running ? '正在挑选你的礼物…' :
    !state.signed ? '每日签到可多抽 ' + bonus + ' 次' :
    !left ? '明天再来领取新的抽奖次数' : '今日签到成功，已增加 ' + bonus + ' 次';
  $('again').textContent = left ? '再抽一次' : state.signed ? '知道了' : '签到领次数';
}
function updateDay() {
  const day = today();
  if (state.day === day) return;
  state.day = day;
  state.signed = false;
  state.used = 0;
  save();
  render();
}
function sign() {
  updateDay();
  if (running || state.signed) return;
  state.signed = true;
  save();
  render();
}

// The pointer is at twelve o'clock. Segment i starts i * step degrees clockwise from it.
const step = 360 / gifts.length;
const angle = index => (360 - index * step) % 360;
let rotation = state.items.length ? angle(state.items[0].index) : 0;
wheel.style.transform = 'rotate(' + rotation + 'deg)';
function drawGift() {
  updateDay();
  if (running || remaining() < 1) return;
  running = true;
  const index = Math.floor(Math.random() * gifts.length);
  state.used++;
  state.items.unshift({ index, at: Date.now() });
  save();
  render();

  const quiet = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const duration = quiet ? 0 : 2850;
  rotation += (quiet ? 0 : 5 * 360) + (angle(index) - rotation % 360 + 360) % 360;
  wheel.style.transition = 'transform ' + duration + 'ms cubic-bezier(.14,.65,.10,1)';
  wheel.style.transform = 'rotate(' + rotation + 'deg)';
  setTimeout(() => {
    running = false;
    updateDay();
    render();
    $('prizeName').textContent = gifts[index];
    $('prizeArt').setAttribute('href','#item-' + index);
    result.showModal();
    $('again').focus();
  }, duration);
}
function showHistory() {
  if (running) return;
  if (result.open) result.close();
  const list = $('records');
  list.replaceChildren();
  $('total').textContent = state.items.length ? '已收集 ' + new Set(state.items.map(item => item.index)).size +
    ' / ' + gifts.length + ' 款，共 ' + state.items.length + ' 份' : '还没有礼物，去转动转盘吧！';
  for (const { index, at } of state.items) {
    const when = new Date(at);
    const li = document.createElement('li');
    li.innerHTML = '<svg viewBox="0 0 96 96" aria-hidden="true"><use width="96" height="96" href="#item-' + index + '"/></svg><b></b><time></time>';
    li.querySelector('b').textContent = gifts[index];
    li.querySelector('time').textContent = number(when.getMonth()+1) + '/' + number(when.getDate()) +
      ' ' + number(when.getHours()) + ':' + number(when.getMinutes());
    list.append(li);
  }
  prizes.showModal();
  list.scrollTop = 0;
}
spin.onclick = drawGift;
$('turnDial').onclick = drawGift;
checkin.onclick = sign;
historyButton.onclick = showHistory;
$('viewGifts').onclick = showHistory;
$('again').onclick = () => {
  result.close();
  updateDay();
  if (remaining()) drawGift();
  else if (!state.signed) sign();
};
for (const dialog of [prizes, result]) {
  dialog.querySelector('.close').onclick = () => dialog.close();
  dialog.onclick = event => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
  };
}
updateDay();
render();
setInterval(updateDay, 15000);
window.addEventListener('focus', updateDay);
document.addEventListener('visibilitychange', updateDay);
`
