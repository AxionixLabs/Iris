import type { AiPromptTemplate, MainTab, MainViewState, PcSoftware, SettingsSection, ThemeAccent } from '../domain/types'

const mainViewStorageKey = 'deskflow.main-view.v1'

// Temporary entry visibility; keep the implementations available for restoration.
export const uiFeatureVisibility = {
  issueFeedback:false,
}

export const defaultMainView:MainViewState = {tab:'device',settingsSection:'appearance'}
export const pcSoftwareCatalog:PcSoftware[] = [
  {id:'neewer-control-center',name:'NEEWER Control Center',target_name:'NEEWER Control Center',prompt_template_id:'default-pc-ncc'},
  {id:'neewer-teleprompter',name:'NEEWER Teleprompter',target_name:'NEEWER Teleprompter',prompt_template_id:'default-pc-teleprompter'},
]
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
    const tab = ['settings','device','devicemesh','pc-desktop'].includes(parsed?.tab) ? parsed.tab as MainTab : defaultMainView.tab
    const settingsSectionMap:Record<string,SettingsSection> = {
      appearance:'appearance', font:'appearance',
      hotkeys:'hotkeys', screenshot:'hotkeys',
      zentao:'zentao', ai:'zentao',
      system:'system',
    }
    const settingsSection = settingsSectionMap[String(parsed?.settingsSection || '')] || defaultMainView.settingsSection
    return {tab,settingsSection}
  } catch { return {...defaultMainView} }
}

const legacyDefaultAiPrompt = '你是一名移动端软件缺陷分析助手。请结合日志、缺陷发生节点截图和录屏，识别最可能的故障现象与根因，并生成可直接提交到禅道的 Bug 信息，包括标题、复现步骤、实际结果、预期结果、影响范围和关键分析依据。不要编造附件中不存在的事实。'

export const defaultAiPromptTemplate:AiPromptTemplate = {
  id:'default-mobile-bug',
  name:'Neewer Home',
  prompt:'项目上下文使用规则\n\n1、缺陷标题前缀：【Test】\n2、安卓开发：xxx；iOS开发：xxx',
}

export const defaultPcAiPromptTemplate:AiPromptTemplate = {
  id:'default-pc-ncc',
  name:'NEEWER Control Center',
  prompt:[
    '你是 NEEWER Control Center（Windows 桌面端）的缺陷分析助手。请根据所选时间范围的日志、问题现象和补充图片，生成供人工二次确认的 Bug 草稿。',
    '给出缺陷标题、复现步骤、实际结果、预期结果、关键日志证据（含时间戳）、影响范围及可能原因。缺少证据时明确标记待确认。',
    '区分日志事实与推测，不编造操作过程、附件内容或根因，不将 Windows 日志当作 Android/iOS 日志。',
    '负责人只能作为建议，不代表已在禅道指派；最终目标和负责人由人工核对。',
  ].join('\n\n'),
}

export const defaultPcTeleprompterAiPromptTemplate:AiPromptTemplate = {
  id:'default-pc-teleprompter',
  name:'NEEWER Teleprompter',
  prompt:[
    '你是 NEEWER Teleprompter（Windows 桌面端）的缺陷分析助手。请根据所选时间范围的日志、问题现象和补充图片，生成供人工二次确认的 Bug 草稿。',
    '给出缺陷标题、复现步骤、实际结果、预期结果、关键日志证据（含时间戳）、影响范围及可能原因。缺少证据时明确标记待确认。',
    '区分日志事实与推测，不编造操作过程、附件内容或根因，不将 Windows 日志当作 Android/iOS 日志。',
    '负责人只能作为建议，不代表已在禅道指派；最终目标和负责人由人工核对。',
  ].join('\n\n'),
}

export const includePcAiPromptTemplate = (templates:AiPromptTemplate[]):AiPromptTemplate[] =>
  [defaultPcAiPromptTemplate,defaultPcTeleprompterAiPromptTemplate].reduce((current,template) =>
    current.length>=20 || current.some(item => item.id === template.id || item.name === template.name)
      ? current : [...current,template],templates)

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
