import * as React from 'react'
import * as jsx from 'react/jsx-runtime'

// Only shared runtime objects, never the native bridge or application state.
const failures=new Map<string,number>()
async function importModule(path:string,base=location.href){
 const url=new URL(path,base),key=url.href,attempt=failures.get(key)||0
 if(attempt)url.searchParams.set('theme-retry',String(attempt))
 try{return await import(/* @vite-ignore */ url.href)}catch(error){failures.set(key,attempt+1);throw error}
}
export const themeSdk={version:1,react:React,jsx,importModule}
Object.defineProperty(globalThis,'__deskflowThemeSdk',{value:themeSdk,configurable:true})
