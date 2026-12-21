/** 统一主题按钮控件：通过 data-control/data-variant 将主题控件样式绑定到标准按钮。 */
import {Loading} from './Loading'
import type {ButtonHTMLAttributes,ReactElement} from 'react'
import type {ButtonVariant} from '../../themes/controlTokens'

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?:ButtonVariant
  busy?:boolean
  iconOnly?:boolean
  icon?:ReactElement<{size?:number}>
}

export function Button({variant='normal',busy=false,iconOnly=variant==='icon'||variant==='iconQuiet',icon,disabled,type='button',children,...props}:ButtonProps) {
  return <button {...props} type={type} data-control="button" data-variant={variant} data-icon-only={iconOnly||undefined} aria-busy={busy||props['aria-busy']||undefined} disabled={disabled||busy}>
    {busy?<Loading size={(icon?.props.size??16)<=14?'compact':'inline'} fallback={icon}/>:icon}
    {children}
  </button>
}
