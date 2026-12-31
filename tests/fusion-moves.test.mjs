import assert from 'node:assert/strict'
import test from 'node:test'
import { slide, sprinkle, stuck } from '../src/recipes/fusion-moves.mjs'

test('fusion consumes each pair once, scores sums, and records the paths of both tiles', () => {
  const board = [2, 2, 2, 2, 4, 0, 2, 2, 4, 4, 8, 0, 0, 2, 2, 2]
  const result = slide(board, 'left')
  assert.deepEqual(result.cells, [4, 4, 0, 0, 4, 4, 0, 0, 8, 8, 0, 0, 4, 2, 0, 0])
  assert.equal(result.points, 24)
  assert.deepEqual(result.origins[4], [4])
  assert.deepEqual(result.origins[5], [6, 7])
  assert.deepEqual(slide(board, 'right').cells, [0, 0, 4, 4, 0, 0, 4, 4, 0, 0, 8, 8, 0, 0, 2, 4])
  assert.deepEqual(board, [2, 2, 2, 2, 4, 0, 2, 2, 4, 4, 8, 0, 0, 2, 2, 2])
})

test('fusion moves along either axis, skips a blocked input and spawns in empty spaces only', () => {
  const board = [2, 4, 0, 0, 2, 0, 0, 0, 2, 4, 0, 0, 2, 2, 0, 0]
  const up = slide(board, 'up')
  assert.deepEqual(up.cells, [4, 8, 0, 0, 4, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
  assert.deepEqual(slide(board, 'down').cells, [0, 0, 0, 0, 0, 0, 0, 0, 4, 8, 0, 0, 4, 2, 0, 0])
  assert.equal(slide(up.cells, 'left'), null)
  assert.equal(sprinkle(up.cells, 0, 0)[2], 2)
  assert.equal(sprinkle(up.cells, 0.999, 0.91)[15], 4)
  assert.equal(up.cells[2], 0)
})

test('fusion detects a dead end without wrapping across rows and permits play beyond the goal', () => {
  const full = [2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 2, 4, 2]
  assert.ok(stuck(full))
  assert.equal(stuck(full.with(0, 0)), false)
  assert.equal(stuck(full.with(2, 4)), false)
  assert.equal(stuck(full.with(0, 1024).with(4, 1024)), false)
  const win = slide(full.with(0, 1024).with(4, 1024), 'up')
  assert.equal(win.cells[0], 2048)
  assert.equal(slide(win.cells.with(1, 2048), 'left').cells[0], 4096)
})
