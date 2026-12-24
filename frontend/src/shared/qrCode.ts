/**
 * 零依赖 ISO/IEC 18004 QR Code 编码器（Byte 模式，ECC Level M，支持 Version 1-10）。
 * 专用于生成高对比度 Wi-Fi 热点配置二维码（WIFI:T:WPA;S:...;P:...;;）。
 */

export type QrMatrix = {
  version: number
  size: number
  modules: Uint8Array
}

type VersionSpec = {
  version: number
  totalCodewords: number
  ecPerBlock: number
  g1Blocks: number
  g1Data: number
  g2Blocks: number
  g2Data: number
  align: readonly number[]
}

/** ISO/IEC 18004 ECC Level M（格式位 00）Version 1-10 参数表。 */
const VERSION_SPECS_M: readonly VersionSpec[] = [
  { version: 1, totalCodewords: 26, ecPerBlock: 10, g1Blocks: 1, g1Data: 16, g2Blocks: 0, g2Data: 0, align: [] },
  { version: 2, totalCodewords: 44, ecPerBlock: 16, g1Blocks: 1, g1Data: 28, g2Blocks: 0, g2Data: 0, align: [6, 18] },
  { version: 3, totalCodewords: 70, ecPerBlock: 26, g1Blocks: 1, g1Data: 44, g2Blocks: 0, g2Data: 0, align: [6, 22] },
  { version: 4, totalCodewords: 100, ecPerBlock: 18, g1Blocks: 2, g1Data: 32, g2Blocks: 0, g2Data: 0, align: [6, 26] },
  { version: 5, totalCodewords: 134, ecPerBlock: 24, g1Blocks: 2, g1Data: 43, g2Blocks: 0, g2Data: 0, align: [6, 30] },
  { version: 6, totalCodewords: 172, ecPerBlock: 16, g1Blocks: 4, g1Data: 27, g2Blocks: 0, g2Data: 0, align: [6, 34] },
  { version: 7, totalCodewords: 196, ecPerBlock: 18, g1Blocks: 4, g1Data: 31, g2Blocks: 0, g2Data: 0, align: [6, 22, 38] },
  { version: 8, totalCodewords: 242, ecPerBlock: 22, g1Blocks: 2, g1Data: 38, g2Blocks: 2, g2Data: 39, align: [6, 24, 42] },
  { version: 9, totalCodewords: 292, ecPerBlock: 22, g1Blocks: 3, g1Data: 36, g2Blocks: 2, g2Data: 37, align: [6, 26, 46] },
  { version: 10, totalCodewords: 346, ecPerBlock: 26, g1Blocks: 4, g1Data: 43, g2Blocks: 1, g2Data: 44, align: [6, 28, 50] },
]

const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)

;(function initGaloisTables() {
  let value = 1
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = value
    GF_LOG[value] = i
    value <<= 1
    if (value & 0x100) value ^= 0x11d
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255]
  }
})()

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return GF_EXP[GF_LOG[a] + GF_LOG[b]]
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1])
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1)
    const factor = GF_EXP[i]
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j]
      next[j + 1] ^= gfMul(poly[j], factor)
    }
    poly = next
  }
  return poly
}

function rsRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount)
  const rem = new Uint8Array(ecCount)
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0]
    for (let j = 0; j < ecCount - 1; j++) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor)
    }
    rem[ecCount - 1] = gfMul(gen[ecCount], factor)
  }
  return rem
}

function chooseSpec(byteLength: number): VersionSpec {
  for (const spec of VERSION_SPECS_M) {
    const totalDataBytes = spec.g1Blocks * spec.g1Data + spec.g2Blocks * spec.g2Data
    const countBits = spec.version <= 9 ? 8 : 16
    const capacityBits = totalDataBytes * 8
    const requiredBits = 4 + countBits + byteLength * 8
    if (requiredBits <= capacityBits) return spec
  }
  throw new Error('二维码内容超出容量上限')
}

function buildDataCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const totalDataBytes = spec.g1Blocks * spec.g1Data + spec.g2Blocks * spec.g2Data
  const countBits = spec.version <= 9 ? 8 : 16
  const bits: number[] = []
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1)
  }

  // Byte mode indicator (0100)
  pushBits(0b0100, 4)
  pushBits(bytes.length, countBits)
  for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8)

  const maxBits = totalDataBytes * 8
  const terminator = Math.min(4, maxBits - bits.length)
  pushBits(0, terminator)
  while (bits.length % 8 !== 0) bits.push(0)

  const codewords = new Uint8Array(totalDataBytes)
  const filledBytes = bits.length / 8
  for (let i = 0; i < filledBytes; i++) {
    let b = 0
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j]
    codewords[i] = b
  }

  const pads = [0xec, 0x11]
  for (let i = filledBytes; i < totalDataBytes; i++) {
    codewords[i] = pads[(i - filledBytes) % 2]
  }
  return codewords
}

function interleaveCodewords(dataCodewords: Uint8Array, spec: VersionSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = []
  const ecBlocks: Uint8Array[] = []
  let offset = 0

  for (let i = 0; i < spec.g1Blocks; i++) {
    const block = dataCodewords.slice(offset, offset + spec.g1Data)
    offset += spec.g1Data
    dataBlocks.push(block)
    ecBlocks.push(rsRemainder(block, spec.ecPerBlock))
  }
  for (let i = 0; i < spec.g2Blocks; i++) {
    const block = dataCodewords.slice(offset, offset + spec.g2Data)
    offset += spec.g2Data
    dataBlocks.push(block)
    ecBlocks.push(rsRemainder(block, spec.ecPerBlock))
  }

  const result = new Uint8Array(spec.totalCodewords)
  let out = 0
  const maxDataLen = Math.max(spec.g1Data, spec.g2Data)
  for (let col = 0; col < maxDataLen; col++) {
    for (let b = 0; b < dataBlocks.length; b++) {
      if (col < dataBlocks[b].length) result[out++] = dataBlocks[b][col]
    }
  }
  for (let col = 0; col < spec.ecPerBlock; col++) {
    for (let b = 0; b < ecBlocks.length; b++) {
      result[out++] = ecBlocks[b][col]
    }
  }
  return result
}

function computeFormatBits(mask: number): number {
  // ECC Level M = 00
  const data = (0b00 << 3) | (mask & 0x7)
  let rem = data << 10
  const poly = 0x537
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= poly << (i - 10)
  }
  return ((data << 10) | rem) ^ 0x5412
}

function computeVersionBits(version: number): number {
  let rem = version << 12
  const poly = 0x1f25
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= poly << (i - 12)
  }
  return (version << 12) | rem
}

function placeFunctionPatterns(spec: VersionSpec): { size: number; modules: Uint8Array; isFunction: Uint8Array } {
  const size = spec.version * 4 + 17
  const modules = new Uint8Array(size * size)
  const isFunction = new Uint8Array(size * size)

  const setFunc = (row: number, col: number, dark: boolean) => {
    if (row < 0 || row >= size || col < 0 || col >= size) return
    const idx = row * size + col
    modules[idx] = dark ? 1 : 0
    isFunction[idx] = 1
  }

  // Finder patterns + 1-module white separators
  const drawFinder = (top: number, left: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = top + r
        const cc = left + c
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6)
        const inInner = r >= 2 && r <= 4 && c >= 2 && c <= 4
        setFunc(rr, cc, inOuter || inInner)
      }
    }
  }
  drawFinder(0, 0)
  drawFinder(0, size - 7)
  drawFinder(size - 7, 0)

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0)
    setFunc(i, 6, i % 2 === 0)
  }

  // Alignment patterns
  const centers = spec.align
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      const cr = centers[i]
      const cc = centers[j]
      const overlapsFinder =
        (i === 0 && j === 0) ||
        (i === 0 && j === centers.length - 1) ||
        (i === centers.length - 1 && j === 0)
      if (overlapsFinder) continue
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc))
          setFunc(cr + dr, cc + dc, dist === 0 || dist === 2)
        }
      }
    }
  }

  // Reserve format info areas + fixed dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(8, i, false)
      setFunc(i, 8, false)
    }
  }
  for (let i = 0; i < 8; i++) setFunc(8, size - 1 - i, false)
  for (let i = 0; i < 7; i++) setFunc(size - 1 - i, 8, false)
  setFunc(size - 8, 8, true)

  // Version info blocks (Version >= 7)
  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version)
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >>> i) & 1) === 1
      const a = Math.floor(i / 3)
      const b = size - 11 + (i % 3)
      setFunc(a, b, dark)
      setFunc(b, a, dark)
    }
  }

  return { size, modules, isFunction }
}

function writeFormatInfo(modules: Uint8Array, size: number, mask: number): void {
  const bits = computeFormatBits(mask)
  // Bit 14 -> 0 mapped onto top-left and split bottom-left/top-right
  const topLeftRow = [8, 8, 8, 8, 8, 8, 8, 8, 7, 5, 4, 3, 2, 1, 0]
  const topLeftCol = [0, 1, 2, 3, 4, 5, 7, 8, 8, 8, 8, 8, 8, 8, 8]
  for (let i = 0; i < 15; i++) {
    const dark = ((bits >>> (14 - i)) & 1)
    modules[topLeftRow[i] * size + topLeftCol[i]] = dark
    if (i < 7) {
      modules[(size - 1 - i) * size + 8] = dark
    } else {
      modules[8 * size + (size - 15 + i)] = dark
    }
  }
}

function placeCodewords(modules: Uint8Array, isFunction: Uint8Array, size: number, codewords: Uint8Array): void {
  let bitIndex = 0
  const totalBits = codewords.length * 8
  let upward = true

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step
      for (let dx = 0; dx < 2; dx++) {
        const col = right - dx
        const idx = row * size + col
        if (isFunction[idx]) continue
        let dark = 0
        if (bitIndex < totalBits) {
          dark = (codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1
        }
        modules[idx] = dark
        bitIndex++
      }
    }
    upward = !upward
  }
}

function maskBit(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0: return (row + col) % 2 === 0
    case 1: return row % 2 === 0
    case 2: return col % 3 === 0
    case 3: return (row + col) % 3 === 0
    case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0
    case 5: return ((row * col) % 2) + ((row * col) % 3) === 0
    case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0
    case 7: return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0
    default: return false
  }
}

function evaluatePenalty(modules: Uint8Array, size: number): number {
  let penalty = 0

  // Rule 1: runs of 5+ same color in rows and columns
  for (let r = 0; r < size; r++) {
    let runColor = modules[r * size]
    let runLen = 1
    for (let c = 1; c < size; c++) {
      const v = modules[r * size + c]
      if (v === runColor) {
        runLen++
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5)
        runColor = v
        runLen = 1
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5)
  }
  for (let c = 0; c < size; c++) {
    let runColor = modules[c]
    let runLen = 1
    for (let r = 1; r < size; r++) {
      const v = modules[r * size + c]
      if (v === runColor) {
        runLen++
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5)
        runColor = v
        runLen = 1
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5)
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r * size + c]
      if (
        v === modules[r * size + c + 1] &&
        v === modules[(r + 1) * size + c] &&
        v === modules[(r + 1) * size + c + 1]
      ) {
        penalty += 3
      }
    }
  }

  // Rule 3: finder-like 1:1:3:1:1 patterns with 4 light modules on either side
  const isPattern = (get: (i: number) => number, start: number): boolean => {
    const a =
      get(start) === 1 && get(start + 1) === 0 && get(start + 2) === 1 && get(start + 3) === 1 &&
      get(start + 4) === 1 && get(start + 5) === 0 && get(start + 6) === 1 &&
      get(start + 7) === 0 && get(start + 8) === 0 && get(start + 9) === 0 && get(start + 10) === 0
    if (a) return true
    return (
      get(start) === 0 && get(start + 1) === 0 && get(start + 2) === 0 && get(start + 3) === 0 &&
      get(start + 4) === 1 && get(start + 5) === 0 && get(start + 6) === 1 && get(start + 7) === 1 &&
      get(start + 8) === 1 && get(start + 9) === 0 && get(start + 10) === 1
    )
  }
  for (let r = 0; r < size; r++) {
    const rowOff = r * size
    for (let c = 0; c <= size - 11; c++) {
      if (isPattern(i => modules[rowOff + i], c)) penalty += 40
    }
  }
  for (let c = 0; c < size; c++) {
    for (let r = 0; r <= size - 11; r++) {
      if (isPattern(i => modules[i * size + c], r)) penalty += 40
    }
  }

  // Rule 4: dark module balance
  let darkCount = 0
  for (let i = 0; i < modules.length; i++) darkCount += modules[i]
  const total = modules.length
  const k = Math.floor(Math.abs(darkCount * 20 - total * 10) / total)
  penalty += k * 10

  return penalty
}

/** 将 UTF-8 字符串编码为 QR Code 二维布尔矩阵。 */
export function encodeQrMatrix(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text)
  const spec = chooseSpec(bytes.length)
  const dataCodewords = buildDataCodewords(bytes, spec)
  const fullCodewords = interleaveCodewords(dataCodewords, spec)
  const { size, modules: baseModules, isFunction } = placeFunctionPatterns(spec)
  placeCodewords(baseModules, isFunction, size, fullCodewords)

  let bestMask = 0
  let bestPenalty = Number.POSITIVE_INFINITY
  let bestModules: Uint8Array = baseModules

  for (let mask = 0; mask < 8; mask++) {
    const candidate = new Uint8Array(baseModules)
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const idx = r * size + c
        if (!isFunction[idx] && maskBit(mask, r, c)) {
          candidate[idx] ^= 1
        }
      }
    }
    writeFormatInfo(candidate, size, mask)
    const score = evaluatePenalty(candidate, size)
    if (score < bestPenalty) {
      bestPenalty = score
      bestMask = mask
      bestModules = candidate
    }
  }

  void bestMask
  return { version: spec.version, size, modules: bestModules }
}

/** 将 QR 矩阵压缩为单条 SVG `<path d="..."/>` 字符串，并按水平连续暗块合并以减少节点数。 */
export function qrMatrixToSvgPath(matrix: QrMatrix, quietZone = 4): string {
  const { size, modules } = matrix
  const parts: string[] = []
  for (let r = 0; r < size; r++) {
    let c = 0
    while (c < size) {
      if (!modules[r * size + c]) {
        c++
        continue
      }
      const start = c
      while (c < size && modules[r * size + c]) c++
      const span = c - start
      parts.push(`M${start + quietZone} ${r + quietZone}h${span}v1h-${span}z`)
    }
  }
  return parts.join('')
}
