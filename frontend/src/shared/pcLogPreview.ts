import type { PcLogPreviewLine } from '../domain/types'

export const pcPreviewPageSize = 30

export const focusPcLogLines = (lines:PcLogPreviewLine[], keyword:string) => {
  const selected = new Set<number>()
  const query = keyword.trim().toLocaleLowerCase()
  lines.forEach((line, index) => {
    if (!/^(warn|warning|error|critical|fatal)$/i.test(line.level) &&
      (!query || !line.message.toLocaleLowerCase().includes(query))) return
    for (let neighbor = Math.max(0, index - 1); neighbor <= Math.min(lines.length - 1, index + 1); neighbor++)
      selected.add(neighbor)
  })
  return lines.flatMap((line, index) => selected.has(index) ? [{line, index}] : [])
}
