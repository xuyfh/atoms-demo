// Each destination is written once. A pair never feeds another merge on the
// same move. Keep the origins for animating both tiles into the same square.
export function slide(cells, dir) {
  const next = Array(16).fill(0)
  const origins = Array.from({ length: 16 }, () => [])
  const vertical = dir === 'up' || dir === 'down'
  const reverse = dir === 'down' || dir === 'right'
  let points = 0
  for (let line = 0; line < 4; line++) {
    const index = (i) => {
      const offset = reverse ? 3 - i : i
      return vertical ? offset * 4 + line : line * 4 + offset
    }
    const occupied = [0, 1, 2, 3].map(index).filter((i) => cells[i])
    let slot = 0
    for (let k = 0; k < occupied.length; k++) {
      const source = occupied[k],
        to = index(slot++)
      next[to] = cells[source]
      origins[to].push(source)
      if (k + 1 < occupied.length && cells[source] === cells[occupied[k + 1]]) {
        origins[to].push(occupied[++k])
        next[to] *= 2
        points += next[to]
      }
    }
  }
  return next.some((v, i) => cells[i] !== v) ? { cells: next, points, origins } : null
}

export function stuck(cells) {
  return cells.every(
    (value, i) => value > 0 && (i % 4 === 3 || value !== cells[i + 1]) && (i >= 12 || value !== cells[i + 4]),
  )
}

export function sprinkle(cells, position, rarity) {
  const empty = cells.flatMap((v, i) => (v ? [] : [i]))
  if (!empty.length) return cells
  const next = cells.slice()
  next[empty[Math.floor(position * empty.length)]] = rarity < 0.9 ? 2 : 4
  return next
}
