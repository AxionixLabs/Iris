export const SCREENSHOT_SUBMISSION_LIMIT = 5

// Display order is also attachment order. A stale explicit choice must never
// silently fall back to a different image or submit a partial selection.
export function resolveScreenshotSubmissionIds(history:ReadonlyArray<{id:string}>, selected:readonly string[]):string[] {
  const ids = [...new Set(selected)]
  if (!ids.length) return history.length ? [history[0].id] : []
  if (ids.length > SCREENSHOT_SUBMISSION_LIMIT) throw new Error(`一次最多选择 ${SCREENSHOT_SUBMISSION_LIMIT} 张截图`)
  if (ids.some(id => !history.some(item => item.id === id))) throw new Error('所选截图已不可用，请重新选择')
  return [...new Set(history.filter(item => ids.includes(item.id)).map(item => item.id))]
}
