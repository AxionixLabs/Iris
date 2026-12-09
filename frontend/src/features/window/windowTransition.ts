/** 等待 WebView2 视口尺寸同步到原生窗口物理尺寸，配合过渡遮罩避免缩放闪烁。 */
const nextFrame = () => new Promise<void>(resolve => {
  const timer = window.setTimeout(() => { window.cancelAnimationFrame(frame); resolve() }, 50)
  const frame = window.requestAnimationFrame(() => { window.clearTimeout(timer); resolve() })
})

// 原生边界为物理像素，WebView CSS 像素会受显示器缩放比影响；需保留原生遮罩直至新视口尺寸就绪。
export async function waitForWindowViewport(width?:number, height?:number) {
  for (let attempt = 0; attempt < 30; attempt++) {
    await nextFrame()
    const ratio = window.devicePixelRatio || 1
    if ((!width || Math.abs(window.innerWidth * ratio - width) < 2) &&
        (!height || Math.abs(window.innerHeight * ratio - height) < 2)) {
      await nextFrame()
      return
    }
  }
  throw new Error('窗口画面尺寸未完成同步')
}
