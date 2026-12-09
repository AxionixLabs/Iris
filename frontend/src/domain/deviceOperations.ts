/**
 * 设备操作记录归并工具：维护最近操作历史列表的去重、排序与条数上限。
 */
import type {DeviceOperation} from './types'

/**
 * 合并单条设备操作记录到现有列表：
 * 若关键展示字段与已有记录完全一致则保持原引用不变；
 * 否则按 id 替换旧记录、按时间倒序排列并最多保留最近 30 条。
 */
export const mergeDeviceOperation = (current:DeviceOperation[], entry:DeviceOperation):DeviceOperation[] => {
  const previous = current.find(item=>item.id===entry.id)
  if (previous && previous.feature===entry.feature && previous.message===entry.message &&
    previous.status===entry.status && previous.path===entry.path && previous.url===entry.url &&
    previous.linkLabel===entry.linkLabel && previous.submissionId===entry.submissionId &&
    previous.statusLabel===entry.statusLabel &&
    previous.analysisEndpoint===entry.analysisEndpoint) return current
  return [{...entry,timestamp:entry.timestamp??Date.now()},...current.filter(item=>item.id!==entry.id)]
    .sort((left,right)=>(right.timestamp||0)-(left.timestamp||0)).slice(0,30)
}
