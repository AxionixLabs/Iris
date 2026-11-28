const nextFrame = () => new Promise<void>(resolve => {
  const timer = window.setTimeout(() => { window.cancelAnimationFrame(frame); resolve() }, 50)
  const frame = window.requestAnimationFrame(() => { window.clearTimeout(timer); resolve() })
})

// Native bounds are physical pixels; WebView CSS pixels include the monitor's
// rasterization scale. Keep the native cover until the new viewport is ready.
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
