import type { AiPromptTemplate, MainTab, MainViewState, SettingsSection, ThemeAccent } from '../domain/types'

const mainViewStorageKey = 'deskflow.main-view.v1'

export const defaultMainView:MainViewState = {tab:'device',settingsSection:'appearance'}
export const themeAccents:ThemeAccent[] = [
  {name:'麂棕',color:'#DE7622',foreground:'#FFFFFF'},
  {name:'藏花红',color:'#C65D7B',foreground:'#241116'},
  {name:'雁灰',color:'#80766E',foreground:'#FFFFFF'},
  {name:'桔梗紫',color:'#813C85',foreground:'#FFFFFF'},
  {name:'桃',color:'#F596AA',foreground:'#351D23'},
  {name:'北瓜黄',color:'#F2A900',foreground:'#332400'},
]

export const loadMainViewState = ():MainViewState => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(mainViewStorageKey) || '{}')
    const tab = ['settings','device','devicemesh'].includes(parsed?.tab) ? parsed.tab as MainTab : defaultMainView.tab
    const settingsSection = ['appearance','font','hotkeys','screenshot','zentao','ai','system'].includes(parsed?.settingsSection)
      ? parsed.settingsSection as SettingsSection : defaultMainView.settingsSection
    return {tab,settingsSection}
  } catch { return {...defaultMainView} }
}

const legacyDefaultAiPrompt = '你是一名移动端软件缺陷分析助手。请结合日志、缺陷发生节点截图和录屏，识别最可能的故障现象与根因，并生成可直接提交到禅道的 Bug 信息，包括标题、复现步骤、实际结果、预期结果、影响范围和关键分析依据。不要编造附件中不存在的事实。'

export const defaultAiPromptTemplate:AiPromptTemplate = {
  id:'default-mobile-bug',
  name:'Neewer Home',
  prompt:'项目上下文使用规则\n\n1. 当前测试项目为 Neewer Home AI 集成测试。\n2. 当前测试轮次为第一轮。\n3. Android 开发负责人为陈仕奇。\n4. iOS 开发负责人为陈仕奇。\n5. 上述信息用于辅助判断日志所属项目、平台及责任归属。\n6. 根据开发人员信息进行初步判定缺陷归属人。',
}

export const normalizeAiPromptTemplates = (raw:unknown):AiPromptTemplate[] => {
  const seen = new Set<string>()
  const templates = (Array.isArray(raw) ? raw : []).flatMap((item:any) => {
    const id = String(item?.id || '').trim()
    const name = String(item?.name || '').trim()
    const prompt = String(item?.prompt || '').trim()
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(id) || seen.has(id) || !name || !prompt) return []
    seen.add(id)
    if (id===defaultAiPromptTemplate.id && name==='通用移动端缺陷' && prompt===legacyDefaultAiPrompt)
      return [{...defaultAiPromptTemplate}]
    return [{id,name:name.slice(0,80),prompt:prompt.slice(0,12000)}]
  }).slice(0,20)
  return templates.length ? templates : [{...defaultAiPromptTemplate}]
}

export const saveMainViewState = (value:MainViewState) => {
  window.localStorage.setItem(mainViewStorageKey,JSON.stringify(value))
}
