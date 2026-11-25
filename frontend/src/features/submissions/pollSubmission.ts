import type {SubmissionTask} from '../../domain/types'
import {submissionPollDelay,submissionWaitView} from '../../domain/submissionWait.ts'

type PollDependencies = {
  current:()=>boolean
  task:()=>SubmissionTask|undefined
  query:()=>Promise<void>
  changed:()=>void
  sleep:(ms:number)=>Promise<void>
  now?:()=>number
}

export const withSubmissionQueryTimeout = async <T>(query:()=>Promise<T>,timeoutMs=10_000):Promise<T> => {
  let timer:ReturnType<typeof setTimeout>|undefined
  try {
    return await Promise.race([query(),new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>reject(new Error('查询状态超过10秒，请检查网络后刷新')),timeoutMs)
    })])
  } finally {
    if (timer!==undefined) clearTimeout(timer)
  }
}

// Query once before checking the deadline: an old task may already have finished
// on the server. Subsequent queries are bounded by persisted phase deadlines.
export const runSubmissionPolling = async (dependencies:PollDependencies) => {
  const now = dependencies.now||Date.now
  while (dependencies.current()) {
    await dependencies.query()
    if (!dependencies.current()) return
    dependencies.changed()
    const task = dependencies.task()
    const view = task && submissionWaitView(task,now())
    if (!task || !view || view.kind==='overdue') return
    await dependencies.sleep(submissionPollDelay(task,now()))
    if (!dependencies.current()) return
  }
}
