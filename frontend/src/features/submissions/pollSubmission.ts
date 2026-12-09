/** AI 提单状态轮询与单次查询超时封装。 */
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

/** 为单次提单状态查询添加 10 秒超时保护。 */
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

// 检查截止时间前先查询一次：旧任务可能已在服务端完成，后续轮询受本地持久化的阶段截止时间约束。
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
