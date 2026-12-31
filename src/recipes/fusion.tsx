import React, { memo, useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import type { Options } from '../model'
import { slide, sprinkle, stuck, type Direction } from './fusion-moves.mjs'

const storageKey = 'forma.fusion.v1'
const directions = { left: '左', up: '上', down: '下', right: '右' }
const keys: Record<string, Direction> = {
  arrowleft: 'left',
  arrowright: 'right',
  arrowup: 'up',
  arrowdown: 'down',
  a: 'left',
  d: 'right',
  w: 'up',
  s: 'down',
}
type Round = {
  cells: number[]
  score: number
  moves: number
  streak: number
  continued: boolean
}
type Game = Round & { best: number; undo?: Round; origins?: number[][] }
const number = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0
function savedRound(value: unknown): Round | undefined {
  if (!value || typeof value !== 'object') return
  const { cells, score, moves, streak, continued } = value as Partial<Round>
  if (
    !Array.isArray(cells) ||
    cells.length !== 16 ||
    !cells.some(Boolean) ||
    !cells.every((v) => number(v) && (!v || (v >= 2 && v <= 131072 && Number.isInteger(Math.log2(v)))))
  )
    return
  return {
    cells,
    score: number(score) ? score : 0,
    moves: number(moves) ? moves : 0,
    streak: number(streak) ? streak : 0,
    continued: continued === true,
  }
}
function spawn(cells: number[]) {
  return sprinkle(cells, Math.random(), Math.random())
}
function fresh(best = 0): Game {
  return { cells: spawn(spawn(Array(16).fill(0))), score: 0, best, moves: 0, streak: 0, continued: false }
}
function loadGame(): Game {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    const round = savedRound(saved)
    if (round)
      return {
        ...round,
        best: Math.max(round.score, number(saved.best) ? saved.best : 0),
        undo: savedRound(saved.undo),
      }
  } catch {
    /* The first save also checks whether storage is writable. */
  }
  return fresh()
}
const won = (game: Game) => !game.continued && game.cells.some((n) => n >= 2048)
function play(game: Game, dir: Direction, position: number, rarity: number): Game {
  if (won(game)) return game
  const step = slide(game.cells, dir)
  if (!step) return game
  const { origins: _, undo: __, best, ...round } = game
  const score = game.score + step.points
  return {
    cells: sprinkle(step.cells, position, rarity),
    origins: step.origins,
    moves: game.moves + 1,
    streak: step.points ? game.streak + 1 : 0,
    score,
    best: Math.max(score, best),
    continued: game.continued,
    undo: round,
  }
}
const iconPaths = {
  arrow: 'M19 12H5m6-6-6 6 6 6',
  undo: 'M4 11h10a6 6 0 0 1 0 12h-3M9 6l-5 5 5 5',
  replay: 'M4 10a8.5 8.5 0 1 1 2 8M4 4v6h6',
  star: 'm12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5Z',
}
function Icon({ name }: { name: keyof typeof iconPaths }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={name === 'star' ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={name === 'star' ? 1 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={iconPaths[name]} />
    </svg>
  )
}

// A panoramic sky above three ridges, with extra space in the centre for play.
const Sky = memo(function Sky() {
  return (
    <div className="sky" aria-hidden="true">
      <div className="curtain" />
      <div className="curtain violet" />
      <svg className="stars" viewBox="0 0 1000 650" preserveAspectRatio="xMidYMid slice">
        {Array.from({ length: 120 }, (_, i) => (
          <circle
            key={i}
            cx={(i * 137) % 1000}
            cy={(i * i * 59) % 520}
            r={0.55 + ((i * 0.61) % 1)}
            opacity={0.25 + ((i * 0.49) % 0.7)}
          />
        ))}
        {[
          [108, 106],
          [181, 420],
          [365, 73],
          [617, 132],
          [807, 49],
          [900, 285],
          [944, 124],
          [48, 345],
        ].map(([x, y]) => (
          <path
            key={x}
            transform={'translate(' + x + ' ' + y + ')'}
            d="M0-7Q1 0 6 0Q1 0 0 7Q-1 0-6 0Q-1 0 0-7"
          />
        ))}
      </svg>
      <svg className="ridges" viewBox="0 0 1000 260" preserveAspectRatio="none">
        <path
          fill="var(--peak)"
          d="M0 70 54 93 110 42 175 123 203 108 284 151 390 75 532 156 630 113 705 133 748 107 794 138 924 17 1000 90V260H0Z"
        />
        <path
          fill="var(--snow)"
          d="M64 85 110 42 155 99 120 73 114 81 107 62 94 80 89 76ZM843 92 924 17 986 77 939 52 946 65 922 44 902 82 903 52Z"
        />
        <path
          fill="var(--ridge)"
          d="M0 96 108 146 170 141 222 162 302 172 470 210 603 177 675 181 760 137 789 158 890 96 906 113 999 60V260H0Z"
        />
        <path fill="var(--pine)" d="M0 152Q158 223 316 213T646 224Q845 210 1000 152V260H0Z" />
        {Array.from({ length: 56 }, (_, i) => {
          const x = (i * 67) % 1000,
            distance = Math.abs(x - 500) / 500
          return (
            <path
              key={x}
              fill="var(--pine)"
              transform={
                'translate(' +
                x +
                ' ' +
                (236 - 68 * distance * distance) +
                ') scale(' +
                (0.26 + distance * (i % 6) * 0.18) +
                ')'
              }
              d="M0-75-10-46-5-48-14-24-7-27-18 0H18L7-27 14-24 5-48 10-46Z"
            />
          )
        })}
      </svg>
    </div>
  )
})

const palette = [
  '#a6f7e7',
  '#90d4ff',
  '#bcb6ff',
  '#f4a8e4',
  '#ffb89e',
  '#ffdc7a',
  '#ceef89',
  '#65f0bd',
  '#5becf7',
  '#f798af',
  '#ffe99d',
]
const colors = (value: number) =>
  ({
    '--tile': palette[(Math.log2(value) - 1) % palette.length],
    '--digits': Math.min(0.093, 0.254 / String(value).length),
  }) as CSSProperties
function Piece({ value, index, sources }: { value: number; index: number; sources?: number[] }) {
  if (!value) return null
  const merge = sources?.length === 2
  return (
    <>
      {sources?.map((source) => {
        if (source === index && !merge) return null
        return (
          <span
            key={source}
            aria-hidden="true"
            className="stone moving"
            data-face={merge ? value / 2 : value}
            style={
              {
                ...colors(merge ? value / 2 : value),
                '--x': (source % 4) - (index % 4),
                '--y': Math.floor(source / 4) - Math.floor(index / 4),
              } as CSSProperties
            }
          />
        )
      })}
      <span
        className={
          'stone tile ' +
          (merge ? 'merge' : sources?.length === 0 ? 'new' : sources && sources[0] !== index ? 'arrive' : '')
        }
        style={colors(value)}
      >
        {value}
      </span>
    </>
  )
}

export default function Fusion({ options }: { options: Options }) {
  const [game, setGame] = useState(loadGame)
  const [saving, setSaving] = useState(true)
  const pointer = useRef<{ x: number; y: number; id: number } | null>(null)
  const board = useRef<HTMLDivElement>(null)
  const win = won(game),
    over = stuck(game.cells)
  const dialog = win || over
  const points = game.score - (game.undo?.score ?? game.score)
  const night = options.dark ?? options.variant === 'A'
  const accent = options.accent || (night ? '#80f8dd' : '#145779')
  function move(dir: Direction) {
    const position = Math.random(),
      rarity = Math.random()
    setGame((g) => play(g, dir, position, rarity))
  }
  function undo() {
    setGame((g) => (g.undo ? { ...g.undo, best: g.best } : g))
    board.current?.focus({ preventScroll: true })
  }
  function restart() {
    setGame(fresh(game.best))
    board.current?.focus({ preventScroll: true })
  }
  useEffect(() => {
    const { origins: _, ...state } = game
    try {
      localStorage.setItem(storageKey, JSON.stringify(state))
      if (!saving) setSaving(true)
    } catch {
      if (saving) setSaving(false)
    }
  }, [game, saving])
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
      const key = event.key.toLowerCase()
      if (!Object.hasOwn(keys, key)) return
      event.preventDefault()
      move(keys[key])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  function press(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0 || dialog) return
    e.currentTarget.focus({ preventScroll: true })
    e.currentTarget.setPointerCapture(e.pointerId)
    pointer.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
  }
  function release(e: PointerEvent<HTMLDivElement>) {
    const start = pointer.current
    if (!start || start.id !== e.pointerId) return
    pointer.current = null
    const x = e.clientX - start.x,
      y = e.clientY - start.y
    if (Math.max(Math.abs(x), Math.abs(y)) < 16) return
    move(Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up')
  }
  return (
    <main
      className={'fusion ' + (night ? 'night' : 'day') + (options.variant === 'B' ? ' flip' : '')}
      style={{ '--accent': accent } as CSSProperties}
    >
      <style>{style}</style>
      <Sky />
      <section className="stage">
        <div className="title">
          <div className="brand">
            <Icon name="star" /> AURORA
          </div>
          <h1>{options.title?.trim() || '极光合数'}</h1>
          <p>
            滑动合并相同数字，点亮 <strong>2048</strong>
          </p>
        </div>
        <div className="metrics">
          <div>
            得分
            <b id="score" aria-live="polite">
              {game.score}
            </b>
            {points > 0 && <em key={game.moves}>+{points}</em>}
          </div>
          <div>
            最佳<b id="best">{game.best}</b>
          </div>
        </div>
        <div className="field">
          <div
            id="board"
            role="group"
            tabIndex={0}
            aria-label="数字棋盘，滑动或使用方向键移动"
            ref={board}
            onPointerDown={press}
            onPointerUp={release}
            onLostPointerCapture={() => {
              pointer.current = null
            }}
          >
            {game.cells.map((value, index) => (
              <div
                className="cell"
                key={index}
                data-index={index}
                data-value={value}
                aria-label={
                  '第' + (Math.floor(index / 4) + 1) + '行，第' + ((index % 4) + 1) + '列，' + (value || '空')
                }
              >
                <Piece key={game.moves} value={value} index={index} sources={game.origins?.[index]} />
              </div>
            ))}
          </div>
          {dialog && (
            <div className="result" role="dialog" aria-label={win ? '目标达成' : '游戏结束'}>
              <Icon name="star" />
              <h2>{win ? '点亮 2048！' : '游戏结束'}</h2>
              <p>
                {win ? '合成了第一颗极光星' : '棋盘已满，无法移动'} · {game.score} 分
              </p>
              {win ? (
                <button
                  id="continue"
                  onClick={() => {
                    setGame({ ...game, continued: true, origins: undefined })
                    board.current?.focus({ preventScroll: true })
                  }}
                >
                  继续挑战
                </button>
              ) : (
                <button onClick={restart}>再玩一局</button>
              )}
            </div>
          )}
          <div className="trail">
            <span>
              <b id="moves">{game.moves}</b> 步
            </span>
            <span className="chain" aria-live="polite">
              {game.streak ? '连续合并 × ' + game.streak : '连合星迹'}
              {[1, 2, 3, 4, 5].map((n) => (
                <i key={n} className={game.streak >= n ? 'lit' : ''}>
                  <Icon name="star" />
                </i>
              ))}
            </span>
          </div>
        </div>
        <div className="actions">
          <button id="undo" onClick={undo} disabled={!game.undo}>
            <Icon name="undo" />
            撤销
          </button>
          <button id="restart" onClick={restart}>
            <Icon name="replay" />
            重新开始
          </button>
        </div>
        <div className="controls">
          <p>方向键 / WASD / 滑动棋盘</p>
          <div>
            {(Object.keys(directions) as Direction[]).map((dir) => (
              <button
                key={dir}
                disabled={dialog}
                data-dir={dir}
                aria-label={'向' + directions[dir] + '移动'}
                onClick={() => move(dir)}
              >
                <Icon name="arrow" />
              </button>
            ))}
          </div>
        </div>
        {!saving && (
          <p className="warning" role="alert">
            无法保存进度，本局仍可继续。
          </p>
        )}
      </section>
    </main>
  )
}

const style = `
*{box-sizing:border-box}
body,h1,h2,p{margin:0}
body{font-family:"Avenir Next",ui-rounded,"PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
.fusion{
 --ink:#f6feff;--muted:#ceeeff;--accent-ink:color-mix(in srgb,var(--accent),white 50%);
 --frame:#132a50bb;--line:#d8faff3d;--key:#20416aab;--slot:#0c204080;
 --peak:#628bb2;--snow:#c1eaee;--ridge:#244c74;--pine:#0b2445;
 color:var(--ink);background:linear-gradient(164deg,#091831 2%,#163861 46%,#4a8697 76%,#efbbb6 100%);
 min-height:100vh;min-height:100svh;display:grid;place-items:center;position:relative;isolation:isolate;
 padding:clamp(12px,3vmin,36px);overflow:hidden;
}
.day{
 --ink:#122d52;--muted:#244766;--accent-ink:color-mix(in srgb,var(--accent),#102949 36%);
 --frame:#ffffff96;--line:#fff9;--key:#ffffffa8;--slot:#5b83a157;
 --peak:#aac9d7;--snow:#edfaff;--ridge:#739fb7;--pine:#396784;
 background:linear-gradient(163deg,#a3ccf6,#c4eff4 42%,#ffeadb 80%,#ffcec3);
}
.sky,.curtain,.stars,.ridges{position:absolute;inset:0;overflow:hidden;pointer-events:none;width:100%;height:100%}
.sky{z-index:-1}
.stars{fill:#fff}
.curtain{
 top:-28%;left:-22%;width:151%;height:80%;border-radius:49%;
 transform:rotate(-15deg);background:linear-gradient(to top, transparent 7%,#5ef7e2aa 12%,#35dfd95e 27%,transparent 52%);
 mask-image:linear-gradient(95deg,transparent 9%,black 24%,#0004 49%,black 73%,transparent);
 filter:blur(15px);animation:breathe 11s ease-in-out infinite alternate
}
.curtain.violet{
 top:-40%;left:-5%;transform:rotate(12deg);
 background:linear-gradient(to top,transparent 6%,#beabff88 10%,#7093ef33 25%,transparent 54%);
 animation-delay:-6s
}
@keyframes breathe{from{opacity:.7;translate:0 -3%}to{opacity:1;translate:0 4%}}
.ridges{top:auto;bottom:-1px;height:min(40vh,37vw)}
.stage{
 --size:min(87vw,calc(100svh - 330px),446px);--side:max(232px,var(--size));
 display:grid;width:var(--side);max-width:100%;gap:18px 6px;align-items:center;
 grid-template-columns:1fr auto;grid-template-areas:"title metrics" "field field" "actions actions" "controls controls"
}
.title{grid-area:title;min-width:0}
.brand,.trail,.chain,.controls>div,.actions,button{display:flex;align-items:center;justify-content:center}
.brand{justify-content:flex-start;font-size:11px;line-height:1;letter-spacing:.26em;font-weight:800;color:var(--accent-ink);gap:6px}
.brand svg{width:16px;height:16px}
h1{font-size:clamp(24px,7vw,34px);letter-spacing:.015em;line-height:1.2;margin:6px 0;font-weight:850;overflow-wrap:anywhere}
p{font-size:clamp(12px,3vw,14px);line-height:1.5;color:var(--muted)}
strong{color:var(--ink)}
.metrics{grid-area:metrics;display:grid;grid-template-columns:1fr 1fr;gap:clamp(8px,3vw,20px);text-align:center}
.metrics>div{position:relative;font-size:12px;color:var(--muted)}
.metrics b{display:block;color:var(--ink);font-size:clamp(19px,5vw,24px);line-height:1.2;margin-top:3px;letter-spacing:-.02em}
.metrics em{position:absolute;top:-4px;left:50%;color:var(--accent-ink);font-style:normal;font-weight:bold;animation:rise .8s both}
@keyframes rise{from{opacity:1;transform:translate(-50%,0)}to{opacity:0;transform:translate(-50%,-18px)}}
.field{
 grid-area:field;position:relative;min-width:0;--gap:clamp(6px,calc(var(--side)*.023),12px);
 padding:var(--gap);border:1px solid var(--line);border-radius:calc(var(--gap)*2.6);
 background:var(--frame);box-shadow:inset 0 2px 0 #ffffff29,0 12px 38px #00183438,0 3px 0 #0c2a4926;
 backdrop-filter:blur(14px)
}
#board{display:grid;grid-template-columns:repeat(4,1fr);grid-template-rows:repeat(4,1fr);gap:var(--gap);aspect-ratio:1;touch-action:none;user-select:none;cursor:grab;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}
#board:active{cursor:grabbing}
.cell,.stone{border-radius:calc(var(--gap)*1.5)}
.cell{position:relative;min-width:0;min-height:0;background:var(--slot);box-shadow:inset 0 2px 5px #07193922,0 1px 1px #d6faff2e}
.stone{
 position:absolute;inset:0;display:grid;place-items:center;letter-spacing:-.04em;
 font-size:calc(var(--side)*var(--digits));line-height:1;font-weight:750;color:#132b48;
 background:linear-gradient(152deg,color-mix(in srgb,var(--tile),white 48%) 0%,var(--tile) 72%);
 box-shadow:inset 0 2px 1px #fffc,inset 0 -4px 0 #09375a2b,0 4px 6px #00121f26
}
.stone::after{content:"";position:absolute;top:10%;left:12%;width:12%;height:5%;background:#fff9;border-radius:99px;transform:rotate(-22deg)}
.cell[data-value="2048"] .stone{box-shadow:inset 0 0 0 3px #fff6c9,0 0 18px #ffd675b8}
.stone.moving::before{content:attr(data-face)}
.stone.moving{animation:slide .12s ease-out forwards;z-index:2}
.stone.arrive{animation:reveal 0s .12s backwards}
.stone.new{animation:pop .14s .1s both}
.stone.merge{animation:fuse .18s .12s both;z-index:1}
@keyframes slide{from{transform:translate(calc(var(--x)*(100% + var(--gap))),calc(var(--y)*(100% + var(--gap))))}99%{opacity:1}to{transform:none;opacity:0}}
@keyframes reveal{from{opacity:0}to{opacity:1}}
@keyframes pop{from{opacity:0;transform:scale(.54)}to{opacity:1;transform:none}}
@keyframes fuse{from{transform:scale(.9);opacity:0}32%{opacity:1;transform:scale(1.12);filter:brightness(1.2)}to{transform:none;opacity:1}}
.trail{justify-content:space-between;padding:var(--gap) 5px 0;color:var(--muted);font-size:12px;line-height:1.4}
.chain i{display:inline-flex;margin-left:2px;opacity:.35}
.chain i:first-child{margin-left:6px}
.chain i.lit{opacity:1;color:var(--accent-ink);filter:drop-shadow(0 0 4px var(--accent));animation:pop .32s both}
.chain svg{width:13px;height:13px}
.actions{grid-area:actions;gap:10px}
button{color:var(--ink);border-radius:13px;border:1px solid var(--line);font:inherit;font-size:14px;font-weight:650;cursor:pointer;background:var(--key);gap:6px;padding:0;min-height:42px;touch-action:manipulation;transition:transform .13s,filter .13s}
button:disabled{opacity:.52;cursor:default}
button:hover:not(:disabled){filter:brightness(1.13)}
button:active:not(:disabled){transform:translateY(2px)}
button:focus-visible,#board:focus-visible{outline:3px solid var(--accent-ink);outline-offset:3px}
button svg{width:18px;height:18px}
.actions button{flex:1}
#restart,.result button{background:var(--accent-ink);color:#102343;border-color:transparent}
.day #restart,.day .result button{color:#fff}
.controls{grid-area:controls;text-align:center}
.controls>div{gap:8px}
.controls p{margin:0 0 8px;font-size:13px}
.controls button{width:min(21%,60px)}
.controls svg{width:21px;height:21px}
[data-dir=right] svg{transform:rotate(180deg)}
[data-dir=up] svg{transform:rotate(90deg)}
[data-dir=down] svg{transform:rotate(-90deg)}
.result{position:absolute;inset:var(--gap) var(--gap) auto;aspect-ratio:1;border-radius:16px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;z-index:3;background:var(--frame);backdrop-filter:blur(14px);animation:pop .25s}
.result>svg{color:var(--accent-ink);width:48px;height:48px}
.result h2{font-size:clamp(24px,4vw,32px)}
.result button{padding-inline:25px;margin-top:8px}
.warning{position:absolute;bottom:2px;left:50%;transform:translateX(-50%);padding:4px 10px;white-space:nowrap;background:var(--frame);border-radius:8px}
@media(max-width:420px),(max-height:650px){
 .stage{gap:11px 4px;--size:min(91vw,calc(100svh - 246px),388px)}
 .brand,.controls p{display:none}
 .metrics b{font-size:clamp(16px,4.8vw,19px)}
 .title p{font-size:12px}
}
@media(min-width:740px),(min-width:480px) and (orientation:landscape){
 .stage{
  --size:min(51vw,calc(100svh - 94px),506px);--left:clamp(198px,32vw,316px);
  width:auto;grid-template-columns:var(--left) var(--side);grid-template-areas:"title field" "metrics field" "actions field" "controls field";
  gap:clamp(14px,4vh,38px) clamp(20px,6vw,88px);grid-template-rows:1fr auto auto 1fr
 }
 .title{align-self:end}
 .flip .stage{grid-template-columns:var(--side) var(--left);grid-template-areas:"field title" "field metrics" "field actions" "field controls"}
 .brand{font-size:13px;gap:9px}
 .brand svg{width:24px;height:24px}
 h1{font-size:clamp(29px,5.5vw,56px);margin:12px 0}
 .title p{font-size:clamp(14px,1.7vw,17px)}
 .metrics{text-align:left;gap:10px}
 .metrics>div{font-size:14px}
 .metrics em{left:55%;top:18px;font-size:18px}
 .metrics b{font-size:clamp(26px,3.6vw,40px)}
 .controls{align-self:start;text-align:left}
 .controls>div{justify-content:space-between;gap:8px}
 .controls button{width:100%}
 .controls svg{width:22px;height:22px}
 .controls p{margin-bottom:10px}
 .trail{font-size:14px}
 .chain svg{height:16px;width:16px}
}
@media(orientation:landscape) and (min-width:600px) and (min-height:520px),(max-width:420px) and (min-height:710px){
 .brand{display:flex}
 .controls p{display:block}
}
@media(orientation:landscape) and (max-height:430px){
 .fusion{padding:10px}
 .stage{--size:min(48vw,calc(100svh - 62px));gap:12px 22px}
 .metrics b{font-size:22px}
 h1{font-size:29px;margin:4px 0}
 .controls p,.brand{display:none}
 .ridges{height:28vh}
}
@media(prefers-reduced-motion:reduce){
 *,*::after{animation:none!important;transition:none!important}
 .moving,.metrics em{display:none}
}
`
