import { test } from 'node:test'
import assert from 'node:assert/strict'
import { points } from '../backend/src/scoring.js'

test('only full seconds remaining count towards the bonus', () => {
  for (const [ms, expected] of [[0,120],[1,119],[5000,115],[5001,114],[18400,101],[19999,100]]) {
    assert.equal(points(true, ms), expected)
  }
})

test('wrong answers and the exact deadline are worth zero', () => {
  assert.equal(points(false, 1000), 0)
  for (const ms of [-1,20000,20100]) assert.equal(points(true, ms), 0)
})
