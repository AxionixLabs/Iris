/** 向外部动态加载的主题包暴露最小共享运行时 SDK（React 与 JSX 运行时），严格隔离宿主桥与业务状态。 */
import * as React from 'react'
import * as jsx from 'react/jsx-runtime'

// 仅共享 React 运行时对象与模块加载器，绝不暴露原生桥或应用业务状态。
const failures=new Map<string,number>()
async function importModule(path:string,base=location.href){
 const url=new URL(path,base),key=url.href,attempt=failures.get(key)||0
 if(attempt)url.searchParams.set('theme-retry',String(attempt))
 try{return await import(/* @vite-ignore */ url.href)}catch(error){failures.set(key,attempt+1);throw error}
}
export const themeSdk={version:1,react:React,jsx,importModule}
Object.defineProperty(globalThis,'__deskflowThemeSdk',{value:themeSdk,configurable:true})
