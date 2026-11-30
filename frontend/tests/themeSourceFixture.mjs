import {dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {readThemeSource} from '../src/themes/theme-source.mjs'
export const readManifest=url=>readThemeSource(dirname(fileURLToPath(url)))
