import type { Actor } from './team'
const faces = [
  {
    tones: ['#ffd1a8', '#fff3bb', '#ff9b40', '#dc5817'],
    turn: -8,
    body: 'M3 68L5 32Q3 2 12 7L23 15Q32 12 42 15L54 7Q61 3 59 33L62 68Z',
    detail: `<path fill="#ce511b" d="M9 21l1-10 9 6m27 0 9-6v10"/>
      <path fill="#fff3df" d="M4 38Q13 33 25 40Q32 35 39 40Q52 33 61 38L62 70H3Z"/>
      <path d="M27 40Q32 37 37 40Q32 49 27 40"/>`,
  },
  {
    tones: ['#ffdd88', '#ffffe2', '#ffe665', '#f3a017'],
    turn: 6,
    wink: true,
    body: 'M1 68Q0 19 24 16Q14 1 29 10Q34-4 38 10Q53 3 42 17Q65 22 63 68Z',
    detail: `<path fill="#de5e0a" d="M23 41Q32 48 41 41Q33 56 23 41"/>
      <path fill="#ff931b" d="M22 41Q32 30 42 41Q32 47 22 41"/>`,
  },
  {
    tones: ['#d4b8a8', '#ffffff', '#fff5df', '#cb9c78'],
    turn: -5,
    body: 'M4 68Q2 35 9 26C-4 13 17-1 23 15Q32 12 41 15C48-1 68 13 55 26Q62 35 60 68Z',
    detail: `<path fill="#d59570" d="M10 22Q4 10 19 16m26 0q15-6 9 6"/>
      <ellipse cx="32" cy="44" rx="12" ry="10" fill="#fff"/>
      <path d="M26 40Q32 36 38 40Q32 49 26 40"/><path d="M32 43v4m-4 1q4-3 8 0" fill="none" stroke="#674338" stroke-width="2"/>`,
  },
  {
    tones: ['#ffb2d8', '#fff6ff', '#ffa2c7', '#e45498'],
    turn: 5,
    body: 'M3 68Q2 32 16 22C0 1 23-8 27 18H37C43-10 62 1 49 22Q63 33 61 68Z',
    detail: `<path fill="#e65a91" d="M19 20Q8 1 17 7Q22 10 23 19M41 19Q48 0 51 9Q52 11 45 21"/>
      <path d="M29 40h6l-3 4Z"/><path d="M26 44q3 5 6 0q3 5 6 0" fill="none" stroke="#793657" stroke-width="2.2"/>`,
  },
  {
    tones: ['#80cdff', '#f9ffff', '#85ceff', '#4664dd'],
    turn: -6,
    body: 'M0 68Q0 23 22 15Q15 4 31 11Q50-3 43 15Q64 20 64 68Z',
    detail: `<g fill="#fff" fill-opacity=".12" stroke="#2c4673" stroke-width="2.3">
      <circle cx="20" cy="33" r="11"/><circle cx="44" cy="33" r="11"/><path d="M4 31h5m22 2h2m22-2h5"/></g>
      <path fill="#ff9831" d="M26 42Q32 37 38 42L32 49Z"/>`,
  },
  {
    tones: ['#9ce4bc', '#f6ffda', '#78e5ad', '#129777'],
    turn: 6,
    happy: true,
    body: 'M2 68Q-2 18 32 18Q66 18 62 68Z',
    detail: `<path fill="#208760" d="M32 20Q18 21 15 8Q31 6 32 20"/>
      <path fill="#56bf55" d="M32 20Q30 1 50 3Q47 21 32 20"/>
      <path d="M24 42h16Q32 59 24 42"/><path fill="#f88983" d="M27 47Q32 44 37 47Q32 54 27 47"/>`,
  },
  {
    tones: ['#c7b2ff', '#fdf6ff', '#ba99ff', '#7752d1'],
    turn: -7,
    body: 'M1 68Q0 46 8 30L9 9Q10 5 23 17Q32 14 41 17Q53 5 55 9L56 30Q64 46 63 68Z',
    detail: `<path fill="#fff" d="m31 15 2 6 5 2-5 2-2 5-2-5-5-2 5-2Z"/>
      <path fill="none" stroke="#593683" stroke-width="2.4" d="M6 40l7 1m-6 6 6-2m38-4 7-1m-7 5 6 2M27 42q5 7 10 0"/>`,
  },
]

const portraits = faces.map(({ tones: [sky, light, fur, shade], body, turn, detail, wink, happy }) => {
  const eyes = [20, 44].map((x) =>
    happy || (wink && x === 44)
      ? `<path d="M${x - 5} 35q5-8 10 0" fill="none" stroke="#332338" stroke-width="3.5"/>`
      : `<g transform="translate(${x + Math.sign(turn)} 33)"><ellipse rx="4.5" ry="6"/><circle cx="-1.4" cy="-2.4" r="1.65" fill="white"/></g>`,
  )
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="sky" x2=".6" y2="1"><stop stop-color="${sky}"/><stop offset="1" stop-color="${shade}"/></linearGradient>
      <radialGradient id="fur" cx=".42" cy=".38" r=".63">
        <stop stop-color="${light}"/><stop offset=".65" stop-color="${fur}"/><stop offset="1" stop-color="${shade}"/>
      </radialGradient>
      <clipPath id="orb"><circle cx="32" cy="32" r="32"/></clipPath>
    </defs>
    <g clip-path="url(#orb)" fill="#332338" stroke-linecap="round">
      <circle cx="32" cy="32" r="32" fill="url(#sky)"/>
      <g transform="rotate(${turn} 32 32)">
        <path d="${body}" fill="url(#fur)"/>
        <g fill="#ff7980" opacity=".45"><ellipse cx="13" cy="41" rx="5" ry="3"/><ellipse cx="51" cy="41" rx="5" ry="3"/></g>
        ${eyes.join('')}${detail}
      </g>
    </g>
  </svg>`
  return 'data:image/svg+xml,' + encodeURIComponent(svg)
})

export function MemberFace({ actor }: { actor: Actor }) {
  const index = { mike: 0, emma: 3, bob: 5, alex: 4 }[actor]
  return <img src={portraits[index]} alt="" width={32} height={32} />
}

export function TeamFaces() {
  return (
    <div className="team" aria-hidden="true">
      {portraits.map((src, i) => (
        <img key={i} src={src} alt="" width={44} height={44} style={{ height: 'auto' }} />
      ))}
    </div>
  )
}
