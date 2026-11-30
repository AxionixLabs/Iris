import assert from 'node:assert/strict'
import {test} from 'node:test'
import {resolveScreenshotSubmissionIds} from '../src/domain/screenshotSubmission.ts'

const history = [{id:'latest'}, {id:'previous'}, {id:'older'}]
test('no selection uses the first history image; an empty history permits current capture fallback', () => {
  assert.deepEqual(resolveScreenshotSubmissionIds(history, []), ['latest'])
  assert.deepEqual(resolveScreenshotSubmissionIds([], []), [])
})
test('explicit selection excludes unselected images and preserves history order without duplicates', () => {
  assert.deepEqual(resolveScreenshotSubmissionIds(history, ['older','previous','older']), ['previous','older'])
  assert.deepEqual(resolveScreenshotSubmissionIds(history, ['previous']), ['previous'])
})
test('missing explicit selections fail rather than substituting the first image or submitting a partial batch', () => {
  assert.throws(() => resolveScreenshotSubmissionIds(history, ['missing']), /不可用/)
  assert.throws(() => resolveScreenshotSubmissionIds(history, ['latest','missing']), /不可用/)
})
test('five attachments are supported; exceeding the downstream limit fails instead of truncating', () => {
  const items = Array.from({length:6}, (_, i) => ({id:String(i)}))
  assert.equal(resolveScreenshotSubmissionIds(items, items.slice(0,5).map(i=>i.id)).length, 5)
  assert.throws(() => resolveScreenshotSubmissionIds(items, items.map(i=>i.id)), /最多选择 5/)
})
