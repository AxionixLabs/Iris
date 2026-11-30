import catalog from 'virtual:deskflow-theme-catalog'
import type {ThemePackageDefinition} from './types'
import {ThemePackageLoader} from './themePackageLoader'

const entries=import.meta.glob<{default:ThemePackageDefinition}>('./*/index.ts')
const loaders=Object.fromEntries(Object.entries(entries).map(([path,load])=>[path.split('/')[1],load]))
export const themeCatalog=catalog
export const themePackageLoader=new ThemePackageLoader(loaders)
