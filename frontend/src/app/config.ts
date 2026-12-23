/**
 * 应用全局前端配置模块：维护主视图导航持久化、PC 桌面软件目录，
 * 以及移动端与桌面端默认 AI 缺陷分析提示词模板的规范化逻辑。
 */
import type { AiPromptTemplate, AppTab, MainTab, MainViewState, PcSoftware, SettingsSection, UpdateState } from '../domain/types'

const mainViewStorageKey = 'iris.main-view.v1'
const updatePreviewStorageKey = 'iris.debug.update-preview'

export const loadUpdatePreviewPreference = () => {
  try { return window.localStorage.getItem(updatePreviewStorageKey) === '1' }
  catch { return false }
}

export const saveUpdatePreviewPreference = (enabled:boolean) => {
  try {
    if (enabled) window.localStorage.setItem(updatePreviewStorageKey,'1')
    else window.localStorage.removeItem(updatePreviewStorageKey)
  } catch {}
}

export function resolveFooterUpdate(tab:AppTab, previewEnabled:boolean,
  update:Pick<UpdateState,'status'|'available_version'>) {
  if (tab==='pc-desktop' && update.available_version &&
    (update.status==='ready' || update.status==='scheduled' || update.status==='applying')) {
    return {version:update.available_version, simulated:false}
  }
  if (previewEnabled && (tab==='settings' || tab==='pc-desktop')) {
    return {version:'0.2.7', simulated:true}
  }
  return null
}

// 临时控制功能入口可见性，保留底层实现以便后续恢复。
export const uiFeatureVisibility = {
  issueFeedback:false,
}

/** 主界面默认激活的标签页与设置子分组。 */
export const defaultMainView:MainViewState = {tab:'device',settingsSection:'appearance'}

/** 支持进行日志分析与提单的 PC 桌面软件目录。 */
export const pcSoftwareCatalog:PcSoftware[] = [
  {id:'neewer-control-center',name:'NEEWER Control Center',target_name:'Neewer Control Center',prompt_template_id:'default-pc-ncc'},
  {id:'neewer-teleprompter',name:'NEEWER Teleprompter',target_name:'Neewer Teleprompter',prompt_template_id:'default-pc-teleprompter'},
]

/**
 * 从 localStorage 读取上次的主视图状态，并将历史版本的标签页与设置分区名称
 * 映射到当前有效值；解析失败时回退到默认视图。
 */
export const loadMainViewState = ():MainViewState => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(mainViewStorageKey) || '{}')
    const rawTab = parsed?.tab === 'devicemesh' ? 'aether' : parsed?.tab
    const tab = ['settings','device','aether','pc-desktop'].includes(rawTab) ? rawTab as MainTab : defaultMainView.tab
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

/** 移动端设备缺陷分析的默认 AI 提示词模板。 */
export const defaultAiPromptTemplate:AiPromptTemplate = {
  id:'default-mobile-bug',
  name:'Neewer Home',
  prompt:'项目上下文使用规则\n\n1、缺陷标题前缀：【Test】\n2、安卓开发：xxx；iOS开发：xxx',
}

/** NEEWER Control Center 桌面端日志分析的默认 AI 提示词模板。 */
export const defaultPcAiPromptTemplate:AiPromptTemplate = {
  id:'default-pc-ncc',
  name:'Neewer Control Center',
  prompt:[
    '你是 NEEWER Control Center（Windows 桌面端）的缺陷分析助手。请根据所选时间范围的日志、问题现象和补充图片，生成供人工二次确认的 Bug 草稿。',
    '给出缺陷标题、复现步骤、实际结果、预期结果、关键日志证据（含时间戳）、影响范围及可能原因。缺少证据时明确标记待确认。',
    '区分日志事实与推测，不编造操作过程、附件内容或根因，不将 Windows 日志当作 Android/iOS 日志。',
    '负责人只能作为建议，不代表已在禅道指派；最终目标和负责人由人工核对。',
  ].join('\n\n'),
}

/** NEEWER Teleprompter 桌面端日志分析的默认 AI 提示词模板。 */
export const defaultPcTeleprompterAiPromptTemplate:AiPromptTemplate = {
  id:'default-pc-teleprompter',
  name:'Neewer Teleprompter',
  prompt:[
    '你是 NEEWER Teleprompter（Windows 桌面端）的缺陷分析助手。请根据所选时间范围的日志、问题现象和补充图片，生成供人工二次确认的 Bug 草稿。',
    '给出缺陷标题、复现步骤、实际结果、预期结果、关键日志证据（含时间戳）、影响范围及可能原因。缺少证据时明确标记待确认。',
    '区分日志事实与推测，不编造操作过程、附件内容或根因，不将 Windows 日志当作 Android/iOS 日志。',
    '负责人只能作为建议，不代表已在禅道指派；最终目标和负责人由人工核对。',
  ].join('\n\n'),
}

/**
 * 确保内置的 PC 桌面端 AI 提示词模板存在于模板列表中；
 * 若已存在同 id 或同名称模板，或列表已达 20 条上限，则跳过补充。
 */
export const includePcAiPromptTemplate = (templates:AiPromptTemplate[]):AiPromptTemplate[] =>
  [defaultPcAiPromptTemplate,defaultPcTeleprompterAiPromptTemplate].reduce((current,template) =>
    current.length>=20 || current.some(item => item.id === template.id ||
      item.name === template.name)
      ? current : [...current,template],templates)

/**
 * 校验并清洗用户配置的 AI 提示词模板列表：
 * 过滤非法 ID 与空字段、按 ID 去重、限制数量与文本长度，并将旧版默认模板平滑迁移。
 */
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
    // 保留旧配置字段以兼容旧版本，模板匹配和提交均不使用它。
    const hasProjectName = !!item && Object.prototype.hasOwnProperty.call(item, 'project_name') && typeof item.project_name === 'string'
    const normalized:AiPromptTemplate = {id,name:name.slice(0,80),prompt:prompt.slice(0,12000)}
    if (hasProjectName) normalized.project_name = item.project_name.trim().slice(0,80)
    return [normalized]
  }).slice(0,20)
  return templates.length ? templates : [{...defaultAiPromptTemplate}]
}

/** 将当前主视图标签页与设置子分组持久化到 localStorage。 */
export const saveMainViewState = (value:MainViewState) => {
  window.localStorage.setItem(mainViewStorageKey,JSON.stringify(value))
}
