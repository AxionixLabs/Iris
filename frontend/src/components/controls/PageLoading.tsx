import {LoadingIcon,useLoadingVisible} from './Loading'

export function PageLoading() {
  const visible=useLoadingVisible()
  return visible?<div className="view empty df-description-text" role="status">
    <LoadingIcon size="panel"/>
    正在加载页面
  </div>:null
}
