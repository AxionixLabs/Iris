/** 亮暗主题切换的圆形遮罩过渡动画控制器。 */
type Theme = 'dark' | 'light'

// 在真实 React 树上方保留一份不可交互的旧主题 DOM 副本，通过圆形裁剪遮罩渐显新主题，直接复用外壳的主题变量。
export async function transitionTheme(nextTheme:Theme, applyTheme:()=>void) {
  const source = document.querySelector<HTMLElement>('.app-shell:not(.dialog-shell)')
  if (!source || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    applyTheme()
    return
  }

  const layer = document.createElement('div')
  const direction = nextTheme === 'light' ? 'dark-to-light' : 'light-to-dark'
  layer.className = `theme-transition-layer theme-transition-${direction}`
  layer.setAttribute('aria-hidden', 'true')
  layer.inert = true
  layer.style.setProperty('--df-theme-transition-background',
    getComputedStyle(source).getPropertyValue('--df-theme-transition-background'))
  const mirror = source.cloneNode(true) as HTMLElement
  mirror.removeAttribute('id')
  mirror.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'))
  mirror.querySelectorAll('[autofocus]').forEach(element => element.removeAttribute('autofocus'))
  layer.appendChild(mirror)
  const sourceNodes = [source, ...source.querySelectorAll<HTMLElement>('*')]
  const mirrorNodes = [mirror, ...mirror.querySelectorAll<HTMLElement>('*')]
  let timeout = 0
  let finish:(event:AnimationEvent)=>void = () => {}
  try {
    document.body.appendChild(layer)
    // 克隆节点挂载并生成布局框后，滚动偏移同步才能生效。
    sourceNodes.forEach((node, index) => {
      mirrorNodes[index].scrollTop = node.scrollTop
      mirrorNodes[index].scrollLeft = node.scrollLeft
    })
    const finished = new Promise<void>(resolve => {
      finish = event => {
        if (event.target === layer && event.animationName === 'deskflow-theme-reveal') resolve()
      }
      layer.addEventListener('animationend', finish)
      layer.addEventListener('animationcancel', finish)
      timeout = window.setTimeout(resolve, 850)
    })
    // 先启动旧主题副本的离场动画，再由 React 应用新主题样式。
    layer.getAnimations()
    applyTheme()
    await finished
  } finally {
    window.clearTimeout(timeout)
    layer.removeEventListener('animationend', finish)
    layer.removeEventListener('animationcancel', finish)
    layer.remove()
  }
}
