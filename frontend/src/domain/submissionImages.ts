import type {SupplementalImage} from './types'

export const actualResultImageRequiredMessage='请添加至少一张实际结果图片'

export function actualResultImageCount(images:SupplementalImage[],includeFrame:boolean,frameAvailable:boolean){
  return images.filter(image=>image.role==='defect_screenshot').length+(includeFrame&&frameAvailable?1:0)
}
