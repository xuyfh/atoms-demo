import test from 'node:test'
import assert from 'node:assert/strict'
import { publicDestination, hostedStudio } from '../src/public-entry.mjs'

test('public landing links use the same first-party desk without relaying visitor data', () => {
  const pages = 'https://xuyfh.github.io/atoms-demo/'
  for (const suffix of ['', 'index.html', '?utm_source=mail']) {
    assert.equal(publicDestination(new URL(pages + suffix)), hostedStudio)
  }
  for (const suffix of ['?home', '?home=1&tracking=abc', 'index.html?home&next=https://example.org']) {
    assert.equal(publicDestination(new URL(pages + suffix)), hostedStudio + '?home')
  }
  for (const suffix of [
    'view.html',
    '?local=1',
    '?example=winter-fast',
    '?home&example=team',
    '?team=1',
    '?share-receiver=1',
    '#opaque',
    '?home#desk=private',
  ])
    assert.equal(publicDestination(new URL(pages + suffix)), undefined)
  for (const domain of [hostedStudio, 'https://another.github.io/atoms-demo/', 'http://localhost:5173/']) {
    assert.equal(publicDestination(new URL(domain + '?home')), undefined)
  }
})
