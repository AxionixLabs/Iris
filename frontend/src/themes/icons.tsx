/** 主题语义图标注册表与统一出口：所有业务组件通过此模块按主题包映射渲染图标，禁止直接散落导入 Lucide。 */
import {forwardRef} from 'react'
import {ArrowUpRight as RawArrowUpRight, Bug as RawBug, Camera as RawCamera, Check as RawCheck, ChevronDown as RawChevronDown, ChevronLeft as RawChevronLeft, ChevronRight as RawChevronRight, ChevronUp as RawChevronUp, Clock3 as RawClock3, FileSearch as RawFileSearch, Info as RawInfo, CircleAlert as RawCircleAlert, Clipboard as RawClipboard, ClipboardCopy as RawClipboardCopy, Clock as RawClock, Command as RawCommand, Copy as RawCopy, Download as RawDownload, Eraser as RawEraser, Eye as RawEye, EyeOff as RawEyeOff, FileText as RawFileText, FolderOpen as RawFolderOpen, Globe2 as RawGlobe2, HardDrive as RawHardDrive, History as RawHistory, Home as RawHome, Image as RawImage, LoaderCircle as RawLoaderCircle, Maximize2 as RawMaximize2, Minimize2 as RawMinimize2, Minus as RawMinus, Monitor as RawMonitor, Moon as RawMoon, Network as RawNetwork, PackageOpen as RawPackageOpen, PackageSearch as RawPackageSearch, Palette as RawPalette, PencilLine as RawPencilLine, Plus as RawPlus, Power as RawPower, Radio as RawRadio, Redo2 as RawRedo2, RefreshCw as RawRefreshCw, Rocket as RawRocket, RotateCcw as RawRotateCcw, Save as RawSave, Scan as RawScan, Search as RawSearch, Settings2 as RawSettings2, ShieldCheck as RawShieldCheck, SlidersHorizontal as RawSlidersHorizontal, Smartphone as RawSmartphone, Sparkles as RawSparkles, Square as RawSquare, Sun as RawSun, Terminal as RawTerminal, Trash2 as RawTrash2, Type as RawType, Undo2 as RawUndo2, Video as RawVideo, Waves as RawWaves, Wrench as RawWrench, X as RawX, type LucideProps} from 'lucide-react'
import {useThemePackage,useThemeRuntime} from './ThemePackageProvider'
import type {ThemeIconRole} from './themePackages'

export const themeIconRegistry = {
  'arrow-up-right':RawArrowUpRight,
  'bug':RawBug,
  'camera':RawCamera,
  'check':RawCheck,
  'chevron-down':RawChevronDown,
  'chevron-left':RawChevronLeft,
  'chevron-right':RawChevronRight,
  'chevron-up':RawChevronUp,
  'time':RawClock3,
  'file-search':RawFileSearch,
  'info':RawInfo,
  'circle-alert':RawCircleAlert,
  'clipboard':RawClipboard,
  'clipboard-copy':RawClipboardCopy,
  'clock':RawClock,
  'command':RawCommand,
  'copy':RawCopy,
  'download':RawDownload,
  'eraser':RawEraser,
  'eye':RawEye,
  'eye-off':RawEyeOff,
  'file-text':RawFileText,
  'folder-open':RawFolderOpen,
  'globe':RawGlobe2,
  'hard-drive':RawHardDrive,
  'history':RawHistory,
  'home':RawHome,
  'image':RawImage,
  'loader-circle':RawLoaderCircle,
  'maximize':RawMaximize2,
  'restore':RawMinimize2,
  'minus':RawMinus,
  'monitor':RawMonitor,
  'moon':RawMoon,
  'network':RawNetwork,
  'package-open':RawPackageOpen,
  'package-search':RawPackageSearch,
  'palette':RawPalette,
  'pencil-line':RawPencilLine,
  'plus':RawPlus,
  'power':RawPower,
  'radio':RawRadio,
  'redo':RawRedo2,
  'refresh-cw':RawRefreshCw,
  'rocket':RawRocket,
  'rotate-ccw':RawRotateCcw,
  'save':RawSave,
  'scan':RawScan,
  'search':RawSearch,
  'settings':RawSettings2,
  'shield-check':RawShieldCheck,
  'sliders-horizontal':RawSlidersHorizontal,
  'smartphone':RawSmartphone,
  'sparkles':RawSparkles,
  'square':RawSquare,
  'sun':RawSun,
  'terminal':RawTerminal,
  'delete':RawTrash2,
  'type':RawType,
  'undo':RawUndo2,
  'video':RawVideo,
  'waves':RawWaves,
  'wrench':RawWrench,
  'x':RawX,
} as const

type IconName = keyof typeof themeIconRegistry

/** 根据当前激活主题包的 icons 映射与自定义图标表渲染对应角色图标。 */
export const ThemeIcon = forwardRef<SVGSVGElement,LucideProps & {role:ThemeIconRole}>(function ThemeIcon({role,...props},ref) {
  const theme = useThemePackage()
  const runtime = useThemeRuntime()
  const Icon = runtime.icons?.[theme.icons[role]] || themeIconRegistry[theme.icons[role] as IconName]
  if(!Icon) throw new Error('主题包 '+theme.id+' 的图标 '+role+' 使用了不支持的名称：'+theme.icons[role])
  return <Icon {...props} ref={ref} data-theme-icon={role}/>
})

function themedIcon(role:ThemeIconRole) {
  const Icon = forwardRef<SVGSVGElement,LucideProps>(function ThemedIcon(props,ref) {
    return <ThemeIcon {...props} role={role} ref={ref}/>
  })
  Icon.displayName = "ThemeIcon("+role+")"
  return Icon
}

export const ArrowUpRight = themedIcon('arrow-up-right')
export const Bug = themedIcon('bug')
export const Camera = themedIcon('camera')
export const Check = themedIcon('check')
export const ChevronDown = themedIcon('chevron-down')
export const ChevronLeft = themedIcon('chevron-left')
export const ChevronRight = themedIcon('chevron-right')
export const ChevronUp = themedIcon('chevron-up')
export const Clock3 = themedIcon('time')
export const FileSearch = themedIcon('file-search')
export const Info = themedIcon('info')
export const CircleAlert = themedIcon('circle-alert')
export const Clipboard = themedIcon('clipboard')
export const ClipboardCopy = themedIcon('clipboard-copy')
export const Clock = themedIcon('clock')
export const Command = themedIcon('command')
export const Copy = themedIcon('copy')
export const Download = themedIcon('download')
export const Eraser = themedIcon('eraser')
export const Eye = themedIcon('eye')
export const EyeOff = themedIcon('eye-off')
export const FileText = themedIcon('file-text')
export const FolderOpen = themedIcon('folder-open')
export const Globe2 = themedIcon('globe')
export const HardDrive = themedIcon('hard-drive')
export const History = themedIcon('history')
export const Home = themedIcon('home')
export const Image = themedIcon('image')
export const LoaderCircle = themedIcon('loader-circle')
export const Maximize2 = themedIcon('maximize')
export const Minimize2 = themedIcon('restore')
export const Minus = themedIcon('minus')
export const Monitor = themedIcon('monitor')
export const Moon = themedIcon('moon')
export const Network = themedIcon('network')
export const PackageOpen = themedIcon('package-open')
export const PackageSearch = themedIcon('package-search')
export const Palette = themedIcon('scene')
export const PencilLine = themedIcon('pencil-line')
export const Plus = themedIcon('plus')
export const Power = themedIcon('power')
export const Radio = themedIcon('radio')
export const Redo2 = themedIcon('redo')
export const RefreshCw = themedIcon('refresh')
export const Rocket = themedIcon('rocket')
export const RotateCcw = themedIcon('rotate-ccw')
export const Save = themedIcon('save')
export const Scan = themedIcon('scan')
export const Search = themedIcon('search')
export const Settings2 = themedIcon('settings')
export const ShieldCheck = themedIcon('shield-check')
export const SlidersHorizontal = themedIcon('sliders-horizontal')
export const Smartphone = themedIcon('phone')
export const Sparkles = themedIcon('sparkles')
export const Square = themedIcon('square')
export const Sun = themedIcon('sun')
export const Terminal = themedIcon('terminal')
export const Trash2 = themedIcon('delete')
export const Type = themedIcon('type')
export const Undo2 = themedIcon('undo')
export const Video = themedIcon('video')
export const Waves = themedIcon('waves')
export const Wrench = themedIcon('brand')
export const X = themedIcon('close')
