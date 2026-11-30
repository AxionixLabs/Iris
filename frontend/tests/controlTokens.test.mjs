import {readManifest} from './themeSourceFixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolveControlVariables} from '../src/themes/controlTokens.ts'
import {validateControls,validateControlReferences} from '../src/themes/control-token-validator.mjs'
import {contract} from '../src/themes/theme-package-validator.mjs'

const manifest=readManifest(new URL('../src/themes/classic/theme.json',import.meta.url))
const validate=value=>{const errors=[];validateControls(value,contract.manifest.controls,'controls',errors);return errors.join('\n')}

test('variant edits are isolated and states inherit without changing cancel/confirm',()=>{
  const before=resolveControlVariables(manifest.controls.dark)
  const fixture=structuredClone(manifest.controls.dark)
  fixture.button.variants.delete.states.hover.background='#123456'
  const after=resolveControlVariables(fixture)
  const changes=Object.keys(after).filter(key=>after[key]!==before[key])
  assert.deepEqual(changes,['--df-control-button-delete-hover-background'])
  assert.equal(after['--df-control-button-delete-disabled-text'],'var(--df-disabled-text)')
  fixture.button.radius='18px'
  const geometry=resolveControlVariables(fixture)
  assert.equal(geometry['--df-button-radius'],'18px')
  assert.equal(geometry['--df-button-gap'],'6px')
  assert.equal(after['--df-control-button-delete-confirm-default-background'],'var(--df-color-danger)')
  assert.equal(before['--df-control-card-default-background'],undefined,'region surfaces bind at the card, after page/window overrides')
})

test('control contract rejects unknown/missing categories, states and visual properties',()=>{
  const value=structuredClone(manifest.controls)
  value.dark.button.variants.confirm.states.hover.wrong='#fff'
  value.dark.button.variants.delete.states.hovre={background:'#fff'}
  delete value.light.dropdown.option.states.selected
  value.light.extra={}
  const errors=validate(value)
  for(const expected of ['wrong 是未定义字段','hovre 是未定义字段','option.states.selected 缺少必填字段','extra 是未定义字段'])assert(errors.includes(expected),errors)
})

test('control contract rejects cycles, undefined variables, numbered tokens and invalid geometry',()=>{
  for(const background of ['var(--df-control-button-normal-default-background)','var(--unknown)','var(--df-palette-color413)','var(broken)']){
    const value=structuredClone(manifest.controls)
    value.dark.button.base.background=background
    assert(validate(value),background)
  }
  const value=structuredClone(manifest.controls)
  value.dark.button.radius='-1px';value.dark.button.gap='';value.dark.field.base.opacity='2'
  value.dark.dropdown.popup.background='red;display:none'
  assert.match(validate(value),/非负 px\/rem/)
  assert.match(validate(value),/非空字符串/)
  assert.match(validate(value),/0 到 1/)
  assert.match(validate(value),/不允许的 CSS/)
})

test('semantic aliases cannot hide undefined tokens or circular references',()=>{
  for(const value of ['var(--df-color-body)','var(--missing-color)']){
    const fixture=structuredClone(manifest),errors=[]
    fixture.tones.dark.body='var(--df-color-text)'
    fixture.tones.dark.text=value
    validateControlReferences(fixture,'theme.json',errors)
    assert.match(errors.join('\n'),/循环变量引用|未声明变量/)
  }
})
