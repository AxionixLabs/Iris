/** 统一主题按钮控件：通过 data-control/data-variant 将主题控件样式绑定到标准按钮。 */
import type {ButtonHTMLAttributes} from 'react'
import type {ButtonVariant} from '../../themes/controlTokens'

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?:ButtonVariant
  busy?:boolean
  iconOnly?:boolean
}

export function Button({variant='normal',busy=false,iconOnly=variant==='icon'||variant==='iconQuiet',disabled,type='button',children,...props}:ButtonProps) {
  return <button {...props} type={type} data-control="button" data-variant={variant} data-icon-only={iconOnly||undefined} aria-busy={busy||props['aria-busy']||undefined} disabled={disabled||busy}>{children}</button>
}
