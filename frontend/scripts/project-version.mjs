import {readFileSync, writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

const root = new URL('../../', import.meta.url)
const paths = ['version.json', 'frontend/package.json', 'frontend/package-lock.json']

function validate(version) {
  // C# AssemblyVersion reserves 65535. Stable releases use exactly three components.
  if (typeof version !== 'string' || !/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/.test(version) ||
      version.split('.').some(part => Number(part) > 65534)) {
    throw new Error('Expected major.minor.patch with components from 0 to 65534: ' + version)
  }
}

function readVersions() {
  return paths.map(path => {
    const file = fileURLToPath(new URL(path, root))
    const raw = readFileSync(file, 'utf8')
    const data = JSON.parse(raw.replace(/^\uFEFF/, ''))
    const targets = path.endsWith('package-lock.json') ? [data, data.packages?.['']] : [data]
    if (targets.some(target => typeof target?.version !== 'string')) {
      throw new Error('Missing root version in ' + path)
    }
    return {file, path, raw, data, targets}
  })
}

function check(files, version) {
  validate(version)
  for (const {path, targets} of files) {
    for (const target of targets) {
      if (target.version !== version) {
        throw new Error(path + ' contains ' + target.version + ', expected ' + version +
          '. Run .\\set-version.ps1 -Version ' + version)
      }
    }
  }
}

function sync(files, version) {
  validate(version)
  const changed = []
  try {
    for (const entry of files) {
      const {file, raw, data, targets} = entry
      if (targets.every(target => target.version === version)) continue
      for (const target of targets) target.version = version
      const eol = raw.includes('\r\n') ? '\r\n' : '\n'
      const json = JSON.stringify(data, null, 2).replaceAll('\n', eol)
      const output = (raw.startsWith('\uFEFF') ? '\uFEFF' : '') + json + (raw.endsWith('\n') ? eol : '')
      changed.push(entry)
      writeFileSync(file, output)
    }
    check(readVersions(), version)
  } catch (error) {
    for (const {file, raw} of changed.reverse()) {
      try { writeFileSync(file, raw) } catch (failure) { console.error('Restore failed:', failure.message) }
    }
    throw error
  }
}

try {
  const files = readVersions()
  const args = process.argv.slice(2)
  if (args.length === 2 && args[0] === '--set') sync(files, args[1])
  else if (args.length === 0) check(files, files[0].data.version)
  else throw new Error('Usage: project-version.mjs [--set major.minor.patch]')
  console.log(files[0].data.version)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
