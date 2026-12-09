/** 主题品牌标识渲染组件：优先使用包内自定义 Brand 组件，其次渲染品牌 Logo 图片或回退图标。 */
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
