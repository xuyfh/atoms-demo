export type Direction = 'up' | 'down' | 'left' | 'right'
export function slide(
  cells: number[],
  dir: Direction,
): {
  cells: number[]
  points: number
  origins: number[][]
} | null
export function stuck(cells: number[]): boolean
export function sprinkle(cells: number[], position: number, rarity: number): number[]
