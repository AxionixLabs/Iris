import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const cssRoot = fileURLToPath(new URL('../src/', import.meta.url))
const cssFiles = [
  resolve(cssRoot, 'styles.css'),
  ...['components/submissions/submissionWait.css', 'styles/appearance.css', 'themes/coast/styles.css', 'styles/theme-packages.css', 'styles/keyboard-focus.css', 'styles/main-window.css', 'styles/records-window.css', 'styles/release-packages.css', 'styles/release-token-setting.css', 'styles/theme-transition.css', 'styles/controls.css'].map(file => resolve(cssRoot, file)),
]

test('CSS typography stays in the four shared text roles', () => {
  const css = cssFiles.map(file => readFileSync(file, 'utf8')).join('\n')
  const literalSizes = [...css.matchAll(/(?<![\w-])font-size\s*:\s*([^;}]+)/g)].map(match => match[1].trim()).filter(value => !value.startsWith('var('))
  const literalWeights = [...css.matchAll(/(?<![\w-])font-weight\s*:\s*([^;}]+)/g)].map(match => match[1].trim()).filter(value => !value.startsWith('var('))

  assert.deepEqual(literalSizes, [])
  assert.deepEqual(literalWeights, [])
  assert.match(css, /--df-app-title-size:/)
  assert.match(css, /--df-feature-title-size:/)
  assert.match(css, /--df-feature-body-size:/)
  assert.match(css, /--df-description-size:/)
})

test('shared palette exposes dark and light surface, text, border and status tokens', () => {
  const css = readFileSync(resolve(cssRoot, 'styles.css'), 'utf8')
  for (const token of [
    '--df-color-page',
    '--df-color-control',
    '--df-color-surface',
    '--df-color-surface-raised',
    '--df-color-inset',
    '--df-color-border',
    '--df-color-text',
    '--df-color-body',
    '--df-color-strong',
    '--df-color-muted',
    '--df-color-success',
    '--df-color-warning',
    '--df-color-danger',
  ]) {
    assert.match(css, new RegExp(`${token}:`))
  }
  assert.match(css, /\.theme-light\s*\{[\s\S]*--df-color-page:/)
  assert.match(css, /--df-ui-inset:var\(--df-region-inset\)/)
})

test('shared CSS color literals are supplied only by package foundation tokens',()=>{
  for(const file of cssFiles.filter(file=>!file.includes('themes'))){
    const declarations=[...readFileSync(file,'utf8').matchAll(/\{([^{}]*)\}/g)].map(match=>match[1]).join('\n')
    assert.doesNotMatch(declarations,/#[0-9a-fA-F]{3,8}\b|\brgba?\(/,file)
  }
})
