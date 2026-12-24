import {useEffect, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import type {KeyboardEvent as ReactKeyboardEvent} from 'react'
import type {ThemeEntranceProps, ThemeSceneComponent, ThemeSceneProps} from '../types'

const workbenchEntranceStyles = `
.workbench-entry {
  position: fixed;
  z-index: 10000;
  inset: 0;
  overflow: hidden;
  isolation: isolate;
  perspective: 1600px;
  background: var(--df-color-page);
  will-change: opacity;
}

.workbench-entry-book {
  position: absolute;
  top: 50%;
  left: 50%;
  width: clamp(280px, 32vw, 420px);
  height: clamp(180px, 30vh, 280px);
  transform: translate(-50%, -50%);
  transform-style: preserve-3d;
}

.workbench-entry-cover {
  position: absolute;
  z-index: 5;
  inset: 0;
  border: 3px solid #383838;
  border-radius: 12px;
  background: linear-gradient(90deg, #4a4a4a 0 48%, #303030 49% 51%, #454545 52% 100%);
  box-shadow: 0 20px 30px rgb(0 0 0 / 32%), inset 0 0 18px rgb(255 255 255 / 8%);
  transform: translateZ(2px);
  transform-origin: center;
  backface-visibility: hidden;
}

.workbench-entry-cover::after {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 8px;
  background: linear-gradient(90deg, transparent, rgb(0 0 0 / 56%), transparent);
  content: '';
  transform: translateX(-50%);
}

.workbench-entry-page {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 50%;
  background-color: #f7f7f7;
  background-image: repeating-linear-gradient(to bottom, transparent 0, transparent 35px, rgb(70 70 70 / 10%) 36px, transparent 38px);
  box-shadow: inset 0 0 40px rgb(0 0 0 / 9%);
  transform-style: preserve-3d;
  will-change: transform, filter;
}

.workbench-entry-page--left {
  left: 0;
  border-right: 1px solid rgb(65 65 65 / 24%);
  background-image: linear-gradient(to right, rgb(0 0 0 / 12%), transparent 12%), repeating-linear-gradient(to bottom, transparent 0, transparent 35px, rgb(70 70 70 / 10%) 36px, transparent 38px);
  transform: scaleX(0);
  transform-origin: right center;
}

.workbench-entry-page--right {
  right: 0;
  border-left: 1px solid rgb(65 65 65 / 24%);
  background-image: linear-gradient(to left, rgb(0 0 0 / 12%), transparent 12%), repeating-linear-gradient(to bottom, transparent 0, transparent 35px, rgb(70 70 70 / 10%) 36px, transparent 38px);
  transform: scaleX(0);
  transform-origin: left center;
}

.workbench-entry-page--left::after,
.workbench-entry-page--right::after {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 12px;
  background: linear-gradient(90deg, transparent, rgb(0 0 0 / 15%));
  content: '';
}

.workbench-entry-page--left::after { right: 0; }
.workbench-entry-page--right::after { left: 0; transform: scaleX(-1); }

.workbench-entry-spine {
  position: absolute;
  z-index: 4;
  top: 0;
  bottom: 0;
  left: calc(50% - 10px);
  width: 20px;
  background: linear-gradient(90deg, #292929, #777 44%, #333 54%, #242424);
  box-shadow: 0 0 22px rgb(0 0 0 / 26%);
  pointer-events: none;
}

.workbench-entry-pen {
  position: absolute;
  z-index: 6;
  top: 50%;
  left: calc(50% - 16px);
  width: clamp(18px, 2vw, 30px);
  height: clamp(112px, 20vh, 176px);
  overflow: visible;
  transform: translateY(-50%) rotate(5deg) translateZ(18px);
  transform-origin: 50% 88%;
  filter: drop-shadow(5px 8px 4px color-mix(in srgb, var(--df-color-inset) 42%, transparent));
  will-change: transform, opacity;
}

.workbench-entry-pen-body { fill: var(--df-accent); stroke: var(--df-accent-border); stroke-width: 2; }
.workbench-entry-pen-highlight { fill: none; stroke: var(--df-color-surface); stroke-width: 2; stroke-linecap: round; opacity: .85; }
.workbench-entry-pen-tip { fill: var(--df-color-strong); }

@media (prefers-reduced-motion: reduce), (prefers-contrast: more), (forced-colors: active) {
  .workbench-entry { visibility: hidden; }
}
`

function WorkbenchSceneView({layoutKey, tone, visible, resizing = false}: ThemeSceneProps) {
  const resizingRef = useRef(resizing)
  resizingRef.current = resizing
  const sceneRef = useRef<HTMLDivElement>(null)
  const previousLayout = useRef(layoutKey)
  const [pageTurn, setPageTurn] = useState(0)
  const [inkMarks, setInkMarks] = useState<{id: number; x: number; y: number}[]>([])
  const [writing, setWriting] = useState(false)
  const [lampOn, setLampOn] = useState(false)
  const [plantWatered, setPlantWatered] = useState(false)
  const [plantWaterCount, setPlantWaterCount] = useState(0)
  const [mugSteaming, setMugSteaming] = useState(false)
  const plantWaterTimeout = useRef<number | null>(null)

  useEffect(() => {
    if (previousLayout.current === layoutKey) return
    previousLayout.current = layoutKey
    setPageTurn(turn => turn + 1)
    setInkMarks([])
    setWriting(false)
  }, [layoutKey])

  useEffect(() => () => {
    if (plantWaterTimeout.current !== null) window.clearTimeout(plantWaterTimeout.current)
  }, [])

  const waterPlant = () => {
    setPlantWaterCount(count => Math.min(3, count + 1))
    setPlantWatered(true)
    if (plantWaterTimeout.current !== null) window.clearTimeout(plantWaterTimeout.current)
    plantWaterTimeout.current = window.setTimeout(() => {
      setPlantWatered(false)
      plantWaterTimeout.current = null
    }, 2200)
  }

  useEffect(() => {
    if (!mugSteaming) return
    const timeout = window.setTimeout(() => setMugSteaming(false), 2600)
    return () => window.clearTimeout(timeout)
  }, [mugSteaming])

  const activateWithKeyboard = (event: ReactKeyboardEvent<SVGSVGElement>, action: 'lamp' | 'plant' | 'mug') => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    if (action === 'lamp') setLampOn(on => !on)
    if (action === 'plant') waterPlant()
    if (action === 'mug') setMugSteaming(true)
  }

  useEffect(() => {
    const scene = sceneRef.current
    const shell = scene?.closest<HTMLElement>('.app-shell')
    if (!scene || !shell) return

    let actionTimer = 0
    let replayingButton: HTMLButtonElement | null = null
    const onWindowAction = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return
      const button = event.target.closest<HTMLButtonElement>('.window-actions .icon-btn:first-child, .window-actions .window-close')
      if (!button) return
      if (button === replayingButton) {
        replayingButton = null
        return
      }
      event.preventDefault()
      event.stopPropagation()
      if (actionTimer) return

      const action = button.classList.contains('window-close') ? 'close' : 'minimize'
      const motionDisabled = window.matchMedia('(prefers-reduced-motion: reduce), (prefers-contrast: more), (forced-colors: active)').matches
      if (motionDisabled) {
        replayingButton = button
        button.click()
        return
      }
      shell.dataset.workbenchWindowAction = action
      actionTimer = window.setTimeout(() => {
        actionTimer = 0
        replayingButton = button
        button.click()
        delete shell.dataset.workbenchWindowAction
      }, 440)
    }
    shell.addEventListener('click', onWindowAction, true)

    const onSceneClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return
      if (event.target.closest('button, a, input, select, textarea, [role="button"], [contenteditable="true"], [data-scene-region], .sidebar, .topbar, .app-footer')) return
      const target = [...scene.querySelectorAll<SVGSVGElement>('[data-scene-action]')].find(element => {
        if (getComputedStyle(element).display === 'none') return false
        const bounds = element.getBoundingClientRect()
        return event.clientX >= bounds.left && event.clientX <= bounds.right
          && event.clientY >= bounds.top && event.clientY <= bounds.bottom
      })
      if (target?.dataset.sceneAction === 'lamp') setLampOn(on => !on)
      if (target?.dataset.sceneAction === 'plant') waterPlant()
      if (target?.dataset.sceneAction === 'mug') setMugSteaming(true)
    }

    shell.addEventListener('click', onSceneClick)
    return () => {
      shell.removeEventListener('click', onSceneClick)
      shell.removeEventListener('click', onWindowAction, true)
      window.clearTimeout(actionTimer)
      delete shell.dataset.workbenchWindowAction
    }
  }, [])

  useEffect(() => {
    const scene = sceneRef.current
    const shell = scene?.closest<HTMLElement>('.app-shell')
    if (!scene || !shell) return

    let frame = 0
    let pointerX = 0
    let pointerY = 0
    let inkSequence = 0
    let clearWritingTimer = 0
    let isWriting = false
    const book = scene.querySelector<SVGSVGElement>('.workbench-book')
    const pen = scene.querySelector<SVGSVGElement>('.workbench-pen')
    if (!book || !pen) return

    const getPenTravel = () => {
      const bookWidth = Number.parseFloat(getComputedStyle(book).width)
      const penWidth = Number.parseFloat(getComputedStyle(pen).width)
      const nibOffset = penWidth * (13 / 40)
      return {
        start: bookWidth * (12 / 160) - nibOffset,
        end: bookWidth * (146 / 160) - nibOffset,
      }
    }
    const setPenToCenter = () => {
      const {start, end} = getPenTravel()
      scene.style.setProperty('--workbench-pen-x', `${(start + end) / 2}px`)
    }
    setPenToCenter()

    const movePen = () => {
      const bounds = shell.getBoundingClientRect()
      const horizontalProgress = Math.max(0, Math.min(1, (pointerX - bounds.left) / bounds.width))
      const verticalProgress = (pointerY - bounds.top) / bounds.height - 0.5
      const {start, end} = getPenTravel()
      scene.style.setProperty('--workbench-pen-x', `${start + horizontalProgress * (end - start)}px`)
      scene.style.setProperty('--workbench-pen-y', `${Math.max(-12, Math.min(12, verticalProgress * 24))}px`)
      scene.style.setProperty('--workbench-pen-angle', `${Math.max(-18, Math.min(18, (horizontalProgress - 0.5) * 36))}deg`)
      frame = 0
    }
    const onPointerMove = (event: PointerEvent) => { if (resizingRef.current) return
      if (isWriting) return
      pointerX = event.clientX
      pointerY = event.clientY
      if (!frame) frame = requestAnimationFrame(movePen)
    }
    const onPointerLeave = () => {
      if (isWriting) return
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      setPenToCenter()
      scene.style.removeProperty('--workbench-pen-y')
      scene.style.removeProperty('--workbench-pen-angle')
    }
    const finishWriting = () => {
      isWriting = false
      setWriting(false)
      setInkMarks([])
      onPointerLeave()
    }
    const onInput = (event: Event) => {
      if (!visible || window.matchMedia('(prefers-reduced-motion: reduce), (prefers-contrast: more), (forced-colors: active)').matches) return
      if (event instanceof InputEvent && !event.inputType.startsWith('insert')) return
      const target = event.target
      const editable = target instanceof HTMLTextAreaElement
        || target instanceof HTMLInputElement && ['text', 'search', 'email', 'url', 'tel', 'password', 'number'].includes(target.type)
        || target instanceof HTMLElement && target.isContentEditable
      if (!editable || target instanceof HTMLInputElement && (target.disabled || target.readOnly)
        || target instanceof HTMLTextAreaElement && (target.disabled || target.readOnly)) return

      inkSequence += 1
      const column = (inkSequence - 1) % 5
      const row = Math.floor((inkSequence - 1) / 5) % 3
      const x = 95 + column * 9
      const y = 56 + row * 10
      const bookStyle = getComputedStyle(book)
      const penStyle = getComputedStyle(pen)
      const bookScale = Number.parseFloat(bookStyle.width) / 160
      const penScale = Number.parseFloat(penStyle.width) / 40
      const penY = Number.parseFloat(penStyle.bottom) - Number.parseFloat(bookStyle.bottom)
        + penScale * 6 - bookScale * 112 + y * bookScale

      if (frame) cancelAnimationFrame(frame)
      frame = 0
      isWriting = true
      scene.style.setProperty('--workbench-pen-x', `${x * bookScale - 13 * penScale}px`)
      scene.style.setProperty('--workbench-pen-y', `${penY}px`)
      scene.style.setProperty('--workbench-pen-angle', `${column % 2 === 0 ? 4 : -3}deg`)
      setWriting(true)
      setInkMarks(marks => [...marks.slice(-9), {id: inkSequence, x, y}])
      window.clearTimeout(clearWritingTimer)
      clearWritingTimer = window.setTimeout(finishWriting, 1150)
    }
    const onFocusOut = (event: FocusEvent) => {
      if (event.relatedTarget instanceof HTMLElement && shell.contains(event.relatedTarget)
        && event.relatedTarget.matches('input, textarea, [contenteditable]')) return
      if (isWriting) finishWriting()
    }
    setWriting(false)
    setInkMarks([])
    shell.addEventListener('input', onInput)
    shell.addEventListener('focusout', onFocusOut)
    shell.addEventListener('pointermove', onPointerMove)
    shell.addEventListener('pointerleave', onPointerLeave)
    return () => {
      shell.removeEventListener('input', onInput)
      shell.removeEventListener('focusout', onFocusOut)
      window.clearTimeout(clearWritingTimer)
      shell.removeEventListener('pointermove', onPointerMove)
      shell.removeEventListener('pointerleave', onPointerLeave)
      isWriting = false
      onPointerLeave()
    }
  }, [layoutKey, visible])

  return (
    <div ref={sceneRef} className="workbench-scene" data-tone={tone} data-lamp-on={lampOn} data-plant-watered={plantWatered} data-plant-bloomed={plantWaterCount >= 3} data-mug-steaming={mugSteaming} data-writing={writing}>
      <div className="workbench-room-glow" aria-hidden="true" />
      <svg className="workbench-window workbench-window--day" aria-hidden="true" viewBox="0 0 300 280" focusable="false">
        <path className="workbench-curtain" d="M8 8H60L49 252H8ZM240 8H292V252H251Z" />
        <rect className="workbench-day-sky" x="36" y="24" width="228" height="210" rx="3" />
        <circle className="workbench-day-sun-glow" cx="216" cy="67" r="34" />
        <circle className="workbench-day-sun-halo" cx="216" cy="67" r="27" />
        <circle className="workbench-day-sun" cx="216" cy="67" r="22" />
        <path className="workbench-day-cloud" d="M52 93Q54 77 70 79Q78 61 96 70Q108 58 121 72Q140 72 143 91H52Z" />
        <path className="workbench-day-cloud workbench-day-cloud--distant" d="M158 111Q160 102 169 103Q176 91 186 99Q197 95 201 106Q211 106 213 114H158Z" />
        <path className="workbench-day-birds" d="M91 124Q98 117 105 124Q112 117 119 124M133 137Q138 132 143 137Q148 132 153 137" />
        <path className="workbench-day-far-hill" d="M37 174Q82 123 118 164Q163 111 197 159Q227 130 264 161V235H36Z" />
        <path className="workbench-day-water" d="M39 181Q81 166 119 181T198 177Q232 169 264 180V219H38Z" />
        <path className="workbench-day-water-lines" d="M57 192H100M128 188H173M201 194H242M76 204H119M151 202H188M210 207H250" />
        <path className="workbench-day-trees" d="M40 181 52 151 64 181 59 181 69 157 80 181 75 181 86 161 98 183 91 183 101 164 112 187 37 194Z" />
        <path className="workbench-day-near-hill" d="M37 207Q76 190 116 203Q157 190 194 204Q228 190 264 202V235H36Z" />
        <path className="workbench-day-house" d="M164 174 187 151 210 174V197H164Z M159 174 187 146 215 174Z" />
        <rect className="workbench-day-house-window" x="174" y="179" width="9" height="11" rx="1" />
        <rect className="workbench-day-house-window" x="191" y="179" width="9" height="11" rx="1" />
        <rect className="workbench-window-frame" x="27" y="15" width="246" height="228" rx="7" />
        <path className="workbench-window-crossbar" d="M150 19V239M31 130H269" />
        <path className="workbench-window-sill" d="M16 248H284L276 260H24Z" />
      </svg>
      <svg className="workbench-window workbench-window--night" aria-hidden="true" viewBox="0 0 300 280" focusable="false">
        <path className="workbench-curtain" d="M8 8H60L49 252H8ZM240 8H292V252H251Z" />
        <rect className="workbench-night-sky" x="36" y="24" width="228" height="210" rx="3" />
        <path className="workbench-night-moon-glow" d="M205 44A25 25 0 1 0 230 81A20 20 0 0 1 205 44Z" />
        <path className="workbench-night-moon" d="M205 44A25 25 0 1 0 230 81A20 20 0 0 1 205 44Z" />
        <g className="workbench-night-star-glow">
          <circle cx="76" cy="69" r="6" />
          <circle cx="156" cy="54" r="5" />
          <circle cx="112" cy="111" r="4.5" />
        </g>
        <circle className="workbench-night-star" cx="76" cy="69" r="2.4" />
        <circle className="workbench-night-star" cx="156" cy="54" r="1.8" />
        <circle className="workbench-night-star" cx="112" cy="111" r="1.6" />
        <path className="workbench-night-horizon" d="M37 181Q73 155 111 175Q146 138 182 168Q220 146 264 178V235H36Z" />
        <path className="workbench-night-water" d="M37 187Q90 177 138 188T264 184V235H36Z" />
        <path className="workbench-night-water-lines" d="M55 203H99M132 198H179M207 205H249M82 218H118M163 215H210" />
        <path className="workbench-night-building" d="M46 177V148H68V183M74 182V158H89V185M101 181V143H123V183M190 182V162H205V186M214 184V149H239V185M243 185V166H260V189" />
        <path className="workbench-night-windows" d="M52 156H56M61 166H65M105 151H110M115 165H119M219 158H223M230 171H234M248 174H252" />
        <rect className="workbench-window-frame" x="27" y="15" width="246" height="228" rx="7" />
        <path className="workbench-window-crossbar" d="M150 19V239M31 130H269" />
        <path className="workbench-window-sill" d="M16 248H284L276 260H24Z" />
      </svg>
      <svg className="workbench-wall-shelf" aria-hidden="true" viewBox="0 0 240 118" focusable="false">
        <path className="workbench-shelf-shadow" d="M14 99H229L222 111H20Z" />
        <path className="workbench-shelf-board" d="M7 87H233L226 101H14Z" />
        <path className="workbench-shelf-bracket" d="M28 99V113M210 99V113" />
        <path className="workbench-shelf-book" d="M30 43H49V87H30ZM53 34H71V87H53ZM76 48H92V87H76Z" />
        <path className="workbench-shelf-vase" d="M171 58H199L196 87H174Z" />
        <path className="workbench-shelf-leaf" d="M184 60Q170 45 180 35Q192 45 184 60Q190 42 205 42Q202 56 184 60Z" />
        <rect className="workbench-shelf-frame" x="111" y="19" width="45" height="67" rx="2" />
        <path className="workbench-shelf-picture" d="M116 77 129 54 138 64 146 47 151 77Z" />
      </svg>
      <svg className="workbench-desk" aria-hidden="true" viewBox="0 0 1440 280" preserveAspectRatio="none" focusable="false">
        <path className="workbench-desk-top" d="M0 80Q360 75 720 80T1440 78V112H0Z" />
        <path className="workbench-desk-edge" d="M0 112H1440V166H0Z" />
        <path className="workbench-desk-leg" d="M48 158H91V280H48ZM1349 158H1392V280H1349Z" />
        <path className="workbench-desk-drawer" d="M430 122H680V158H430ZM760 122H1010V158H760Z" />
        <path className="workbench-desk-handle" d="M525 140H585M855 140H915" />
        <path className="workbench-desk-grain" d="M126 96H371M1068 95H1310" />
      </svg>
      <svg className="workbench-plant" data-scene-action="plant" role="button" tabIndex={0} aria-label={plantWaterCount >= 3 ? '绿植已开花，继续浇水' : `给绿植浇水，已浇 ${plantWaterCount} 次，共 3 次开花`} onClick={waterPlant} onKeyDown={event => activateWithKeyboard(event, 'plant')} viewBox="0 0 120 150">
        <path className="workbench-plant-leaves" d="M58 91Q29 69 39 38Q67 53 63 86Q69 46 97 32Q103 68 67 94Q91 64 116 69Q105 96 68 103Z" />
        <path className="workbench-plant-stem" d="M62 99 62 43M64 91 94 49M62 95 43 55" />
        <g className="workbench-plant-flowers" aria-hidden="true">
          <path className="workbench-plant-flower-stems" d="M61 57 47 34M68 54 71 27M75 58 91 38" />
          <g className="workbench-flower-head">
            <circle cx="47" cy="30" r="6" /><circle cx="41" cy="30" r="4" /><circle cx="53" cy="30" r="4" /><circle cx="47" cy="24" r="4" /><circle cx="47" cy="36" r="4" />
            <circle className="workbench-flower-center" cx="47" cy="30" r="2.5" />
          </g>
          <g className="workbench-flower-head">
            <circle cx="71" cy="23" r="6" /><circle cx="65" cy="23" r="4" /><circle cx="77" cy="23" r="4" /><circle cx="71" cy="17" r="4" /><circle cx="71" cy="29" r="4" />
            <circle className="workbench-flower-center" cx="71" cy="23" r="2.5" />
          </g>
          <g className="workbench-flower-head">
            <circle cx="92" cy="34" r="6" /><circle cx="86" cy="34" r="4" /><circle cx="98" cy="34" r="4" /><circle cx="92" cy="28" r="4" /><circle cx="92" cy="40" r="4" />
            <circle className="workbench-flower-center" cx="92" cy="34" r="2.5" />
          </g>
        </g>
        <path className="workbench-plant-water" d="M48 9Q39 21 48 25Q57 21 48 9ZM82 17Q75 27 82 31Q89 27 82 17Z" />
        <path className="workbench-planter" d="M32 98H94L85 145H43Z" />
        <path className="workbench-planter-rim" d="M28 93H98V103H28Z" />
      </svg>
      <svg className="workbench-mug" data-scene-action="mug" role="button" tabIndex={0} aria-label="让咖啡冒出热气" onKeyDown={event => activateWithKeyboard(event, 'mug')} viewBox="0 0 100 100">
        <path className="workbench-mug-handle" d="M68 35H80Q95 35 91 51Q88 65 69 64" />
        <path className="workbench-mug-body" d="M20 29H72V75Q72 87 60 87H32Q20 87 20 75Z" />
        <path className="workbench-mug-steam" d="M37 23Q31 16 38 10Q45 4 39 -2M53 23Q47 16 54 10Q61 4 55 -2" />
        <ellipse className="workbench-mug-coffee" cx="46" cy="30" rx="26" ry="8" />
        <path className="workbench-mug-glint" d="M29 42V68" />
      </svg>
      <svg className="workbench-lamp" data-scene-action="lamp" role="button" tabIndex={0} aria-label={lampOn ? '关闭台灯' : '打开台灯'} aria-pressed={lampOn} onKeyDown={event => activateWithKeyboard(event, 'lamp')} viewBox="0 0 120 180">
        <path className="workbench-lamp-beam" d="M31 54H89L107 143H13Z" />
        <ellipse className="workbench-lamp-glow" cx="60" cy="152" rx="56" ry="22" />
        <path className="workbench-lamp-shade" d="M22 49Q29 19 60 14Q91 19 98 49L85 58H35Z" />
        <path className="workbench-lamp-stem" d="M59 56 67 119M42 122H87" />
        <path className="workbench-lamp-base" d="M30 130H98L106 141H22Z" />
        <circle className="workbench-lamp-bulb" cx="60" cy="52" r="5" />
      </svg>
      <svg className="workbench-book" aria-hidden="true" viewBox="0 0 160 112" focusable="false">
        <path className="workbench-book-cover" d="M7 38Q42 24 79 39Q111 23 151 35L151 99Q111 87 79 103Q44 87 7 101Z" />
        <path className="workbench-book-left" d="M12 39Q46 29 78 44L78 97Q45 82 12 95Z" />
        <path className="workbench-book-right" d="M81 44Q113 30 146 39L146 94Q111 82 81 97Z" />
        <path className="workbench-book-spine" d="M79 43Q76 69 79 101" />
        <path className="workbench-book-lines" d="M22 49Q46 42 68 51M22 57Q46 50 68 59M22 65Q46 58 68 67M22 73Q46 66 62 75M91 51Q112 42 136 48M91 59Q113 50 136 56M91 67Q113 58 136 64M91 75Q110 67 130 72" />
        <g className="workbench-ink-marks">
          {inkMarks.map(mark => <path key={mark.id}
            d={`M${mark.x} ${mark.y}q2 -2 4 0t4 0`}
            onAnimationEnd={() => setInkMarks(marks => marks.filter(current => current.id !== mark.id))}
          />)}
        </g>
        {pageTurn > 0 && <g key={pageTurn} className="workbench-turn-page">
          <path d="M80 44Q112 30 145 39L145 94Q112 82 80 98Z" />
          <path className="workbench-book-lines" d="M91 51Q113 42 136 48M91 59Q113 50 136 56M91 67Q113 58 130 64" />
        </g>}
      </svg>
      <svg className="workbench-pen" aria-hidden="true" viewBox="0 0 40 100" focusable="false">
        <g className="workbench-pen-writing-motion">
          <path className="workbench-pen-shadow" d="M19 9 28 12 19 83 15 94 12 82Z" />
          <path className="workbench-pen-body" d="M17 7 27 10 18 78 10 76Z" />
          <path className="workbench-pen-cap" d="M17 7Q19 2 24 5L27 10 16 11Z" />
          <path className="workbench-pen-nib" d="M10 76 18 78 13 94Z" />
          <path className="workbench-pen-glint" d="M21 17 15 68" />
        </g>
      </svg>
    </div>
  )
}


function WorkbenchEntrance({tone, complete}: ThemeEntranceProps) {
  const entryRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const motionDisabled = window.matchMedia('(prefers-reduced-motion: reduce), (prefers-contrast: more), (forced-colors: active)').matches
    const entry = entryRef.current
    const book = entry?.querySelector<HTMLElement>('.workbench-entry-book')
    const cover = entry?.querySelector<HTMLElement>('.workbench-entry-cover')
    const leftPage = entry?.querySelector<HTMLElement>('.workbench-entry-page--left')
    const rightPage = entry?.querySelector<HTMLElement>('.workbench-entry-page--right')
    const spine = entry?.querySelector<HTMLElement>('.workbench-entry-spine')
    const pen = entry?.querySelector<SVGSVGElement>('.workbench-entry-pen')
    if (motionDisabled || document.visibilityState === 'hidden' || !entry || !book || !cover || !leftPage || !rightPage || !spine || !pen) {
      complete(true)
      return
    }

    const shell = document.querySelector<HTMLElement>('.app-shell:not(.dialog-shell):not(.clipboard-popup)')
    const wasInert = shell?.inert ?? false
    if (shell) shell.inert = true

    const openingDuration = 1120
    const openingDelay = 240
    const openingOptions: KeyframeAnimationOptions = {
      duration: openingDuration,
      delay: openingDelay,
      easing: 'cubic-bezier(.22,.72,.24,1)',
      fill: 'forwards',
    }
    const coverAnimation = cover.animate([
      {opacity: 1, transform: 'translateZ(2px) rotateY(0deg)'},
      {opacity: 1, transform: 'translateZ(2px) rotateY(-18deg)', offset: .34},
      {opacity: 0, transform: 'translateZ(2px) rotateY(-72deg)'},
    ], {duration: 560, delay: openingDelay + 180, easing: 'cubic-bezier(.4,0,.8,.35)', fill: 'forwards'})
    const leftAnimation = leftPage.animate([
      {transform: 'scaleX(0) rotateY(0deg) translateZ(0)', filter: 'brightness(.92)'},
      {transform: 'scaleX(.5) rotateY(-13deg) translateZ(36px)', filter: 'brightness(1.08)', offset: .2},
      {transform: 'scaleX(1.02) rotateY(0deg) translateZ(0)', filter: 'brightness(1)'},
    ], openingOptions)
    const rightAnimation = rightPage.animate([
      {transform: 'scaleX(0) rotateY(0deg) translateZ(0)', filter: 'brightness(.92)'},
      {transform: 'scaleX(.5) rotateY(13deg) translateZ(36px)', filter: 'brightness(1.08)', offset: .2},
      {transform: 'scaleX(1.02) rotateY(0deg) translateZ(0)', filter: 'brightness(1)'},
    ], openingOptions)
    const spineAnimation = spine.animate([
      {opacity: 1, transform: 'scaleX(1)'},
      {opacity: .68, transform: 'scaleX(1.5)', offset: .22},
      {opacity: 1, transform: 'scaleX(1)'},
    ], openingOptions)
    const penAnimation = pen.animate([
      {opacity: 1, transform: 'translateY(-50%) rotate(16deg) translateZ(26px)'},
      {opacity: 1, transform: 'translateY(-50%) rotate(5deg) translateZ(18px)', offset: .44},
      {opacity: 0, transform: 'translateY(-50%) rotate(-4deg) translateZ(18px)'},
    ], {duration: 900, delay: 180, easing: 'cubic-bezier(.22,.72,.24,1)', fill: 'forwards'})

    let active = true
    void Promise.all([coverAnimation.finished, leftAnimation.finished, rightAnimation.finished, spineAnimation.finished, penAnimation.finished]).then(() => {
      if (!active) return
      const fade = entry.animate([{opacity: 1}, {opacity: 0}], {duration: 260, easing: 'ease-out', fill: 'forwards'})
      return fade.finished
    }).then(() => {
      if (!active) return
      if (shell) shell.inert = wasInert
      complete(true)
    }).catch(() => {
      if (!active) return
      active = false
      if (shell) shell.inert = wasInert
      complete(true)
    })

    return () => {
      active = false
      coverAnimation.cancel()
      leftAnimation.cancel()
      rightAnimation.cancel()
      spineAnimation.cancel()
      penAnimation.cancel()
      if (shell) shell.inert = wasInert
    }
  }, [complete])

  return createPortal(
    <>
      <style>{workbenchEntranceStyles}</style>
      <div ref={entryRef} className="workbench-entry" data-tone={tone} aria-hidden="true">
        <div className="workbench-entry-book">
          <div className="workbench-entry-cover" />
          <div className="workbench-entry-page workbench-entry-page--left" />
          <div className="workbench-entry-page workbench-entry-page--right" />
          <div className="workbench-entry-spine" />
          <svg className="workbench-entry-pen" viewBox="0 0 40 150" focusable="false">
            <path className="workbench-entry-pen-body" d="M15 9Q16 2 21 2Q26 2 27 9L25 112 20 143 15 112Z" />
            <path className="workbench-entry-pen-highlight" d="M19 15 18 101" />
            <path className="workbench-entry-pen-tip" d="M15 112 25 112 20 143Z" />
          </svg>
        </div>
      </div>
    </>,
    document.body,
  )
}
export const WorkbenchScene = Object.assign(WorkbenchSceneView, {Entrance: WorkbenchEntrance}) as ThemeSceneComponent






