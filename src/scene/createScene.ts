import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { startFrameLoop } from './frameLoop.js'
import { Dusting } from './dusting.js'
import { SnowFall, type Wind } from './snow.js'
import { createCrystalTree, TREE } from './tree.js'

export interface SceneOptions {
  /** The panel the snow falls over. Presses anywhere on it move the snow. */
  stage: HTMLElement
  /** Covers the whole stage. */
  canvas: HTMLCanvasElement
  /**
   * Where the tree stands, as boxes on the stage. At the top of the page it
   * stands inside `start`, with air round it; at the celebration it fills `end`
   * exactly; at the closing words it fills `close`. In between it travels from
   * one to the next.
   */
  slots: { start: HTMLElement; end: HTMLElement; close: HTMLElement }
  flakes: number
  reducedMotion: { readonly matches: boolean }
  /** Where the reader has scrolled to: 0 at the top, 1 at the celebration, 2 at the closing words. Read every frame. */
  progress(): number
  /** Called when the eased progress the scene is drawn at changes, so the page can keep in step with it. */
  onProgress?(progress: number): void
}

export interface Scene {
  /** A gust from below that throws all the snow up. */
  gust(): void
  /** A burst of coloured light on the tree, as from a firework going off nearby. `side` is -1 (left) to 1 (right). */
  flash(colour: string, side: number): void
  dispose(): void
}

/** A long lens from far back, so the tree is not swollen at the foot by perspective. */
const FIELD_OF_VIEW = 20
/** The camera stands this far in front of the plane the tree is on. */
const DISTANCE = 14
/** The drawing buffer is kept under this many pixels, whatever the screen. */
const MAX_PIXELS = 3_400_000
/** A press shorter than this is a puff of air; held longer, it starts a whirl. */
const HOLD_MS = 240
/** Angular speed of a fully wound whirl at its eye, radians per second. */
const WHIRL_SPIN = 2.8
/** How much of its first box the tree fills, by height and by width. */
const FILL_HEIGHT = 0.78
const FILL_WIDTH = 0.9
/** The foot looks lower than it is, seen from slightly above, so the tree stands this share of its height higher. */
const RAISE = 0.045
/** How many places on the tree a flake can come to rest in. */
const DUSTING_PLACES = 620
/** The tree makes its journey to the celebration between these two points of the scroll. */
const TRAVEL_FROM = 0.04
const TRAVEL_TO = 0.82
/** And sinks under the closing words between these two. */
const SINK_FROM = 1.04
const SINK_TO = 1.78

/** Where the tree stands: the middle of its foot, and its size. */
interface Standing {
  x: number
  y: number
  scale: number
}

/** Builds the scene, starts drawing it, and wires up the pointer. Throws if WebGL is not available. */
export function createScene({
  stage,
  canvas,
  slots,
  flakes,
  reducedMotion,
  progress,
  onProgress,
}: SceneOptions): Scene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.95
  // What the glass refracts is drawn at half size: it is blurred by the glass anyway.
  renderer.transmissionResolutionScale = 0.5

  const scene = new THREE.Scene()
  // A plain bright room for the mirror cone and the glass to reflect.
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = 0.7
  pmrem.dispose()

  const tanHalf = Math.tan(THREE.MathUtils.degToRad(FIELD_OF_VIEW / 2))
  const camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.5, 60)
  camera.position.set(0, 0, DISTANCE)

  // rig places and sizes the tree; lean tips it toward the camera so the turns of glass show their tops;
  // turn spins it.
  const rig = new THREE.Group()
  const lean = new THREE.Group()
  const turn = new THREE.Group()
  lean.rotation.x = 0.13
  turn.add(createCrystalTree())
  lean.add(turn)
  rig.add(lean)
  scene.add(rig)

  const snow = new SnowFall(flakes)
  scene.add(snow.mesh)

  // The snow that settles on the tree is a child of it, so it turns and travels with it.
  const dusting = new Dusting(DUSTING_PLACES)
  turn.add(dusting.mesh)
  const contact = new THREE.Vector3()
  snow.onLand = (x, y, z) => dusting.settleNear(turn.worldToLocal(contact.set(x, y, z)))

  // Lit from the upper right, like the beam of light on the page.
  scene.add(new THREE.HemisphereLight('#dfe7ff', '#1b1f2b', 0.35))
  const fill = new THREE.DirectionalLight('#a9bdf0', 0.5)
  fill.position.set(-3, 1, 2)
  const sun = new THREE.DirectionalLight('#ffffff', 1.5)
  sun.position.set(3.4, 2.6, 1.6)
  // Dark until a firework goes off.
  const flare = new THREE.PointLight('#ffffff', 0, 14, 2)
  scene.add(fill, sun, flare)

  const from: Standing = { x: 0, y: 0, scale: 1 }
  const to: Standing = { x: 0, y: 0, scale: 1 }
  const last: Standing = { x: 0, y: 0, scale: 1 }
  /** Where the tree's foot rests right now, before it bobs. */
  let footY = 0
  /** On the plane the tree is on, one CSS pixel is this many world units. */
  let worldPerPixel = 0.005

  /** Stands the tree in the middle of a box on the stage, filling the given share of it. */
  const stand = (box: HTMLElement, fillHeight: number, fillWidth: number, raise: number, target: Standing) => {
    const frame = canvas.getBoundingClientRect()
    const room = box.getBoundingClientRect()
    target.scale = Math.min(
      (room.height * worldPerPixel * fillHeight) / TREE.top,
      (room.width * worldPerPixel * fillWidth) / (TREE.reach * 2),
    )
    target.x = (room.left + room.width / 2 - (frame.left + frame.width / 2)) * worldPerPixel
    const centreY = (frame.top + frame.height / 2 - (room.top + room.height / 2)) * worldPerPixel
    target.y = centreY - target.scale * TREE.top * (0.5 - raise)
  }

  /** Puts the tree where it stands at this point of the scroll: on its way to the celebration, then sinking from it. */
  const place = (at: number) => {
    const travelled = THREE.MathUtils.smootherstep(at, TRAVEL_FROM, TRAVEL_TO)
    const sunk = THREE.MathUtils.smootherstep(at, SINK_FROM, SINK_TO)
    const between = (pick: (standing: Standing) => number) => {
      const arrived = pick(from) + (pick(to) - pick(from)) * travelled
      return arrived + (pick(last) - arrived) * sunk
    }
    const scale = between((standing) => standing.scale)
    const x = between((standing) => standing.x)
    footY = between((standing) => standing.y)
    rig.scale.setScalar(scale)
    rig.position.set(x, footY, 0)
    snow.setObstacle(x, footY, 0, scale, TREE.reach)
  }

  /** The eased share of the scroll the scene is drawn at. It runs a little behind the real one. */
  let scrolled = progress()

  const resize = () => {
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (width === 0 || height === 0) return
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2, Math.sqrt(MAX_PIXELS / (width * height))))
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()

    // On the plane through the origin, pixels and world units are in step.
    worldPerPixel = (2 * DISTANCE * tanHalf) / height
    snow.setView({ distance: DISTANCE, tanHalf, aspect: camera.aspect, worldPerPixel })

    stand(slots.start, FILL_HEIGHT, FILL_WIDTH, RAISE, from)
    stand(slots.end, 1, 1, 0, to)
    stand(slots.close, 1, 1, 0, last)
    place(scrolled)
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  observer.observe(slots.start)
  observer.observe(slots.end)
  observer.observe(slots.close)
  resize()
  onProgress?.(scrolled)

  // --- The pointer -----------------------------------------------------------

  const wind: Wind = { origin: new THREE.Vector3(0, 0, DISTANCE), axis: new THREE.Vector3(0, 0, -1), spin: 0, amount: 0, energy: 0 }
  const raycaster = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  let pressed = false
  let pressedAt = 0
  let pressId = -1
  /** Where the pointer is over the window, -1..1 each way. The scene leans after it. */
  let lookX = 0
  let lookY = 0
  let leanX = 0
  let leanY = 0

  /** Points the wind's line through the pointer. */
  const aim = (event: PointerEvent) => {
    const frame = canvas.getBoundingClientRect()
    ndc.set(
      ((event.clientX - frame.left) / frame.width) * 2 - 1,
      -((event.clientY - frame.top) / frame.height) * 2 + 1,
    )
    raycaster.setFromCamera(ndc, camera)
    wind.origin.copy(raycaster.ray.origin)
    wind.axis.copy(raycaster.ray.direction)
  }

  const onDown = (event: PointerEvent) => {
    if (event.button !== 0) return
    // Controls keep their own clicks.
    if (event.target instanceof Element && event.target.closest('button, a')) return
    aim(event)
    snow.puff(wind.origin, wind.axis, reducedMotion.matches ? 1 : 3)
    wind.energy = Math.max(wind.energy, 0.2)
    pressed = true
    pressedAt = performance.now()
    pressId = event.pointerId
  }
  const onMove = (event: PointerEvent) => {
    lookX = (event.clientX / window.innerWidth) * 2 - 1
    lookY = (event.clientY / window.innerHeight) * 2 - 1
    if (pressed && event.pointerId === pressId) aim(event)
  }
  const onUp = (event: PointerEvent) => {
    if (event.pointerId === pressId) pressed = false
  }
  stage.addEventListener('pointerdown', onDown)
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)

  // --- The frame -------------------------------------------------------------

  let spin = 0.6
  const stopLoop = startFrameLoop(canvas, (dt, now) => {
    const time = now / 1000
    const still = reducedMotion.matches

    // Follow the scroll, a little behind it, and tell the page where the scene has got to.
    const wanted = progress()
    const before = scrolled
    scrolled += (wanted - scrolled) * (still ? 1 : Math.min(1, dt * 7))
    if (Math.abs(wanted - scrolled) < 0.0005) scrolled = wanted
    if (scrolled !== before) {
      place(scrolled)
      onProgress?.(scrolled)
    }

    // The camera drifts a little after the pointer, so near flakes slide past far ones.
    const ease = Math.min(1, dt * 2.5)
    leanX += ((still ? 0 : lookX) - leanX) * ease
    leanY += ((still ? 0 : lookY) - leanY) * ease
    camera.position.set(leanX * 0.4, -leanY * 0.2, DISTANCE)
    camera.lookAt(0, 0, 0)

    // The tree turns slowly on its axis and floats.
    if (!still) spin += dt * 0.16
    turn.rotation.y = spin + leanX * 0.35
    rig.position.y = footY + (still ? 0 : Math.sin(time * 0.8) * 0.012 * rig.scale.y)

    // A held press winds the whirl up; letting go lets it die down.
    const holding = pressed && now - pressedAt > HOLD_MS
    wind.amount += ((holding ? 1 : 0) - wind.amount) * Math.min(1, dt * (holding ? 3.5 : 2))
    wind.spin += ((holding ? (still ? WHIRL_SPIN * 0.4 : WHIRL_SPIN) : 0) - wind.spin) * Math.min(1, dt * 2.5)
    wind.energy *= Math.exp(-dt / 1.6)

    // The tree has moved this frame; contacts are worked out against where it is now.
    turn.updateWorldMatrix(true, false)
    snow.step(dt, time, wind, still ? 0.4 : 1)
    dusting.step(dt)
    flare.intensity *= Math.exp(-dt * 3.2)
    renderer.render(scene, camera)
  })

  return {
    gust() {
      const still = reducedMotion.matches
      snow.lift(still ? 0.6 : 2.2)
      dusting.shake()
      wind.energy = Math.max(wind.energy, still ? 0.3 : 1.2)
    },
    flash(colour, side) {
      flare.color.set(colour)
      flare.position.set(rig.position.x + side * 2.4, footY + rig.scale.y * 1.1, 2.6)
      flare.intensity = reducedMotion.matches ? 10 : 26
    },
    dispose() {
      stopLoop()
      observer.disconnect()
      stage.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      snow.dispose()
      dusting.dispose()
      renderer.dispose()
    },
  }
}
