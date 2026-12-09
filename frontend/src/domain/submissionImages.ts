/**
 * 提单补充图片的业务校验常量与计数辅助函数。
 */
import type {SupplementalImage} from './types'

/** 提交前缺少实际结果图片时展示的提示文案。 */
export const actualResultImageRequiredMessage='请添加至少一张实际结果图片'

/**
 * 统计当前有效“实际结果”图片数量：
 * 包括角色为 defect_screenshot 的补充图片，以及启用且可用的录屏缺陷帧。
 */
export function actualResultImageCount(images:SupplementalImage[],includeFrame:boolean,frameAvailable:boolean){
  return images.filter(image=>image.role==='defect_screenshot').length+(includeFrame&&frameAvailable?1:0)
}
