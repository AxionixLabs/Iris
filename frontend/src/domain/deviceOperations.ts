import type {DeviceOperation} from './types'

export const mergeDeviceOperation = (current:DeviceOperation[], entry:DeviceOperation):DeviceOperation[] => {
  const previous = current.find(item=>item.id===entry.id)
  if (previous && previous.feature===entry.feature && previous.message===entry.message &&
    previous.status===entry.status && previous.path===entry.path && previous.url===entry.url &&
    previous.linkLabel===entry.linkLabel && previous.submissionId===entry.submissionId &&
    previous.refreshSubmissionId===entry.refreshSubmissionId && previous.statusLabel===entry.statusLabel &&
    previous.analysisEndpoint===entry.analysisEndpoint) return current
  return [{...entry,timestamp:entry.timestamp??Date.now()},...current.filter(item=>item.id!==entry.id)]
    .sort((left,right)=>(right.timestamp||0)-(left.timestamp||0)).slice(0,30)
}
