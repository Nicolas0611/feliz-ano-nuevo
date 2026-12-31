import '@fontsource/poppins/400.css'
import '@fontsource/poppins/500.css'
import './styles.css'
import { createFireworks } from './fireworks.js'
import { createScene, type Scene } from './scene/createScene.js'

/** This far along either leg of the scroll, its end has arrived and the fireworks go off. */
const ARRIVED = 0.9
/** Scrolled back above this, the fireworks are ready to go off again on the next arrival. */
const REARMED = 0.55
/** The share of the scroll that leads to the celebration. The rest leads on from it to the closing words. */
const FIRST_LEG = 150 / 260

const stage = document.querySelector<HTMLElement>('#stage')!
const canvas = document.querySelector<HTMLCanvasElement>('#scene')!
const sky = document.querySelector<HTMLCanvasElement>('#fireworks')!
const slotStart = document.querySelector<HTMLElement>('#slot-start')!
const slotEnd = document.querySelector<HTMLElement>('#slot-end')!
const slotClose = document.querySelector<HTMLElement>('#slot-close')!
const hint = document.querySelector<HTMLElement>('#hint')!
const descend = document.querySelector<HTMLButtonElement>('#descend')!
const celebrate = document.querySelector<HTMLButtonElement>('#celebrate')!
const year = document.querySelector<HTMLElement>('#year')!
const countdown = document.querySelector<HTMLElement>('#countdown')!
const mega = document.querySelector<HTMLElement>('#mega')!
const megaYear = document.querySelector<HTMLElement>('#mega-year')!
const countTitle = document.querySelector<HTMLElement>('#count-title')!
const countSub = document.querySelector<HTMLElement>('#count-sub')!

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
// Fewer flakes on a small screen: there is less picture to fill, and less to draw it with.
const flakes = window.matchMedia('(max-width: 780px)').matches ? 650 : 1300

// The page greets the coming year, or the one that has just begun during its first week.
const today = new Date()
const justBegun = today.getMonth() === 0 && today.getDate() <= 7
const newYear = justBegun ? today.getFullYear() : today.getFullYear() + 1
year.textContent = String(newYear)
megaYear.textContent = String(newYear)
mega.setAttribute('aria-label', `Feliz ${newYear}`)
if (justBegun) {
  countdown.textContent = `${newYear} ya está aquí`
  countTitle.textContent = 'Ya está aquí'
  countSub.textContent = `${newYear} acaba de empezar`
} else {
  const left = 'Faltan pocas horas'
  countdown.textContent = `${left} para ${newYear}`
  countTitle.textContent = left
  countSub.textContent = `para estrenar ${newYear}`
}

const fireworks = createFireworks({
  canvas: sky,
  reducedMotion,
  // Each shell that bursts throws its colour onto the tree, from the side it went off on.
  onBurst(colour, x) {
    scene?.flash(colour, Math.max(-1, Math.min(1, (x - 0.5) * 3)))
  },
})

let scene: Scene | undefined
const launch = () => {
  fireworks.launch()
  scene?.gust()
}

const scrollSpan = () => document.documentElement.scrollHeight - window.innerHeight

/** Where the reader is: 0 at the greeting, 1 at the celebration, 2 at the closing words. */
const scrollProgress = () => {
  const span = scrollSpan()
  if (span <= 0) return 0
  const share = Math.min(1, Math.max(0, window.scrollY / span))
  return share <= FIRST_LEG ? share / FIRST_LEG : 1 + (share - FIRST_LEG) / (1 - FIRST_LEG)
}

// The page is played by the scroll: the styles read --p and --q, and the fireworks go off on arrival.
const fireOnArrival = () => {
  let armed = true
  return (along: number) => {
    if (armed && along >= ARRIVED) {
      armed = false
      launch()
    } else if (!armed && along < REARMED) {
      armed = true
    }
  }
}
const atCelebration = fireOnArrival()
const atClosing = fireOnArrival()
const showProgress = (progress: number) => {
  const arriving = Math.min(1, progress)
  const leaving = Math.max(0, progress - 1)
  stage.style.setProperty('--p', arriving.toFixed(4))
  stage.style.setProperty('--q', leaving.toFixed(4))
  stage.dataset.act =
    arriving < 0.3 ? 'greeting' : arriving <= 0.62 ? 'between' : leaving < 0.4 ? 'celebration' : 'closing'
  atCelebration(arriving)
  atClosing(leaving)
}

try {
  scene = createScene({
    stage,
    canvas,
    slots: { start: slotStart, end: slotEnd, close: slotClose },
    flakes,
    reducedMotion,
    progress: scrollProgress,
    onProgress: showProgress,
  })
  stage.dataset.ready = ''
} catch {
  stage.dataset.unsupported = ''
  canvas.remove()
  hint.textContent = 'Este navegador no puede dibujar la nieve ni el árbol: hace falta WebGL.'
  // Without the scene there is nobody to report the scroll, so the page follows it by itself.
  const follow = () => showProgress(scrollProgress())
  window.addEventListener('scroll', follow, { passive: true })
  follow()
}

descend.addEventListener('click', () => {
  // Down to the celebration, not past it to the closing words.
  window.scrollTo({
    top: scrollSpan() * FIRST_LEG,
    behavior: reducedMotion.matches ? 'auto' : 'smooth',
  })
})
celebrate.addEventListener('click', launch)
