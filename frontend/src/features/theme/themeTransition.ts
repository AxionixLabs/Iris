type Theme = 'dark' | 'light'

// Keep an inert copy of the outgoing theme above the live React tree while the
// circular mask reveals the new theme. It reuses the shell's theme variables.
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
    // Scroll offsets only take effect after the copy has a layout box.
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
    // Start the outgoing copy's animation before React applies the new theme.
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
