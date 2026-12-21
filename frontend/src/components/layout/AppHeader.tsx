/** 主窗口顶部标题栏组件：包含品牌标识、拖动热区、禅道连接状态、提单记录入口及窗口控制按钮。 */
import {Button} from '../controls/Button'
import {ThemeBrand} from '../../themes/ThemeBrand'
import { Maximize2, Minimize2, Minus, X } from '../../themes/icons'

type AppHeaderModel = Record<string, any>

export function AppHeader({model}:{model:AppHeaderModel}) {
  const { zentaoConnection, submissionRecordsOpen, openSubmissionRecords, call, windowFullscreen, toggleWindowFullscreen } = model as any
  return <header className="topbar native-drag-region" data-scene-region="chrome" data-scene-key="window-header"><div className="brand-mark"><ThemeBrand/></div><div className="brand-copy"><b>Iris</b><span>桌面效率工具箱</span></div><div className="drag-hint"> 轻量 · 快捷 </div>{zentaoConnection.visible&&<div className={`zentao-account-status ${zentaoConnection.status}`} title={zentaoConnection.message} aria-live="polite"><span className="zentao-account-name df-description-text">{zentaoConnection.username}</span><span className="zentao-account-state df-description-text"><i/>{zentaoConnection.status==='online'?'在线':zentaoConnection.status==='reconnecting'?'重连中':'已过期'}</span></div>}{zentaoConnection.visible&&zentaoConnection.status==='online'&&<Button variant="normal" className={`topbar-submission-records df-description-text${submissionRecordsOpen?' active':''}`} type="button" title="查看所有提单记录" aria-label="提单记录" busy={model.openingRecords} onClick={()=>void openSubmissionRecords()}>提单记录</Button>}<div className="window-actions"><Button variant="icon" className="icon-btn" type="button" title="最小化" aria-label="最小化" onClick={()=>void call('minimize_window')}><Minus size={17}/></Button><Button variant="icon" className="icon-btn" type="button" title={windowFullscreen?'退出全屏':'全屏'} aria-label={windowFullscreen?'退出全屏':'全屏'} onClick={()=>void toggleWindowFullscreen()}>{windowFullscreen?<Minimize2 size={16}/>:<Maximize2 size={16}/>}</Button><Button variant="icon" className="icon-btn window-close" type="button" title="关闭" aria-label="关闭" onClick={()=>void call('close_window')}><X size={17}/></Button></div></header>
}
