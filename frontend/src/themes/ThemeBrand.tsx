import {useState} from 'react'
import {useThemePackage,useThemeRuntime} from './ThemePackageProvider'
import {ThemeIcon} from './icons'

export function ThemeBrand() {
  const {assets} = useThemePackage()
  const {Brand} = useThemeRuntime()
  const [failedAsset,setFailedAsset] = useState('')
  if(Brand)return <Brand/>
  return assets.logo && failedAsset!==assets.logo
    ? <img src={assets.logo} alt="" aria-hidden="true" onError={()=>setFailedAsset(assets.logo)}/>
    : <ThemeIcon role="brand" size={23} aria-hidden="true"/>
}
