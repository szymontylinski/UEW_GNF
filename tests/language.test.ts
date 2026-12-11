import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolveLanguage } from '../frontend/src/language.js'

test('manual selection overrides a hosting hint, even for English', () => {
  assert.equal(resolveLanguage('en', 'pl', ['nl-NL']), 'en')
  assert.equal(resolveLanguage('nl', 'en', ['pl-PL']), 'nl')
})

test('hosting hint overrides the browser', () => {
  assert.equal(resolveLanguage(null, 'pl', ['nl']), 'pl')
  assert.equal(resolveLanguage('bad', 'nl', ['en']), 'nl')
  assert.equal(resolveLanguage(null, 'en', ['pl']), 'en')
})

test('browser fallback respects priority, regional tags and unsupported languages', () => {
  assert.equal(resolveLanguage(null, null, ['de', 'nl-BE', 'pl']), 'nl')
  assert.equal(resolveLanguage(null, null, ['PL-pl']), 'pl')
  assert.equal(resolveLanguage(null, null, ['de-DE']), 'en')
  assert.equal(resolveLanguage(null, null, []), 'en')
})

const read = (code: string): Record<string, string> =>
  JSON.parse(readFileSync('frontend/src/locales/' + code + '.json', 'utf8'))
const tokens = (text: string) => (text.match(/{{\w+}}/g) || []).sort()
for (const language of ['pl','nl']) {
  test(language + ' has every key and interpolation token', () => {
    const en = read('en')
    const resource = read(language)
    assert.deepEqual(Object.keys(resource).sort(), Object.keys(en).sort())
    for (const [key, text] of Object.entries(en)) {
      assert.ok(resource[key].trim(), key)
      assert.deepEqual(tokens(resource[key]), tokens(text), key)
    }
  })
}
