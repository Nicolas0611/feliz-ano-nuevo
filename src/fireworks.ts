/** The cold light of the page, with champagne and the pale tints of the tree. Each shell is one colour, or one colour with a white heart. */
const COLOURS = ['#ffffff', '#a9c4ff', '#ffdca3', '#c9b6ff', '#9df0cf']

/** Sparks fall this fast, in stage heights per second squared. */
const GRAVITY = 0.32

interface Rocket {
  x: number
  y: number
  vx: number
  vy: number
  /** Height at which it bursts, as a share of the stage from the top. */
  burstAt: number
  colour: string
  delay: number
}

interface Spark {
  x: number
  y: number
  previousX: number
  previousY: number
  vx: number
  vy: number
  age: number
  life: number
  colour: string
  /** Sparks of a crackling shell blink out and in as they die. */
  crackle: boolean
}

export interface Fireworks {
  /** Sends up a volley of shells. */
  launch(): void
  dispose(): void
}

export interface FireworksOptions {
  canvas: HTMLCanvasElement
  reducedMotion: { readonly matches: boolean }
  /** Called when a shell bursts, with its colour and where it is across the stage, 0..1. */
  onBurst?: (colour: string, x: number) => void
}

/**
 * Fireworks drawn on a 2D canvas laid over the stage. Positions are kept in
 * shares of the stage (0..1 across, 0..1 down, with speeds in stage heights
 * per second) so a resize in the middle of a volley changes nothing.
 * The loop only runs while something is in the air.
 */
export function createFireworks({ canvas, reducedMotion, onBurst }: FireworksOptions): Fireworks {
  const context = canvas.getContext('2d')!
  const rockets: Rocket[] = []
  const sparks: Spark[] = []
  let width = 1
  let height = 1
  let raf = 0
  let last = 0

  const resize = () => {
    const ratio = Math.min(window.devicePixelRatio, 2)
    width = Math.max(1, canvas.clientWidth)
    height = Math.max(1, canvas.clientHeight)
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()

  const burst = (rocket: Rocket) => {
    const still = reducedMotion.matches
    const count = still ? 36 : 80 + Math.floor(Math.random() * 50)
    const power = 0.2 + Math.random() * 0.13
    const ring = Math.random() < 0.25
    const crackle = !still && Math.random() < 0.35
    const heart = Math.random() < 0.5
    for (let i = 0; i < count; i++) {
      // A direction on a sphere, seen flat: most sparks head for the rim, some come straight at you.
      const angle = Math.random() * Math.PI * 2
      const spread = ring ? 0.92 + Math.random() * 0.08 : Math.sqrt(1 - Math.pow(Math.random(), 2))
      const speed = power * spread * (0.85 + Math.random() * 0.3)
      sparks.push({
        x: rocket.x,
        y: rocket.y,
        previousX: rocket.x,
        previousY: rocket.y,
        // Speeds are in stage heights, so across the stage they are scaled by its shape.
        vx: (Math.cos(angle) * speed * height) / width + rocket.vx * 0.3,
        vy: Math.sin(angle) * speed + rocket.vy * 0.2,
        age: 0,
        life: 1.1 + Math.random() * 0.9,
        colour: heart && spread < 0.5 ? '#ffffff' : rocket.colour,
        crackle,
      })
    }
    onBurst?.(rocket.colour, rocket.x)
  }

  const stroke = (fromX: number, fromY: number, toX: number, toY: number, colour: string, alpha: number, size: number) => {
    context.strokeStyle = colour
    // A wide faint stroke under a thin bright one stands in for the glow.
    context.globalAlpha = alpha * 0.22
    context.lineWidth = size * 4
    context.beginPath()
    context.moveTo(fromX * width, fromY * height)
    context.lineTo(toX * width, toY * height)
    context.stroke()
    context.globalAlpha = alpha
    context.lineWidth = size
    context.stroke()
  }

  const frame = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.05)
    last = now

    // Fade what is already drawn instead of clearing it, so everything leaves a short trail.
    context.globalCompositeOperation = 'destination-out'
    context.globalAlpha = 1
    context.fillStyle = `rgba(0, 0, 0, ${1 - Math.exp(-dt * 9)})`
    context.fillRect(0, 0, width, height)
    context.globalCompositeOperation = 'lighter'
    context.lineCap = 'round'

    for (let i = rockets.length - 1; i >= 0; i--) {
      const rocket = rockets[i]
      if (rocket.delay > 0) {
        rocket.delay -= dt
        continue
      }
      const fromX = rocket.x
      const fromY = rocket.y
      rocket.vy += GRAVITY * 0.35 * dt
      rocket.x += rocket.vx * dt
      rocket.y += rocket.vy * dt
      stroke(fromX, fromY, rocket.x, rocket.y, '#eef3ff', 0.8, 1.6)
      if (rocket.y <= rocket.burstAt || rocket.vy >= -0.05) {
        burst(rocket)
        rockets.splice(i, 1)
      }
    }

    const drag = Math.exp(-dt * 1.5)
    for (let i = sparks.length - 1; i >= 0; i--) {
      const spark = sparks[i]
      spark.age += dt
      if (spark.age >= spark.life) {
        sparks.splice(i, 1)
        continue
      }
      spark.previousX = spark.x
      spark.previousY = spark.y
      spark.vx *= drag
      spark.vy = spark.vy * drag + GRAVITY * dt
      spark.x += spark.vx * dt
      spark.y += spark.vy * dt

      const left = 1 - spark.age / spark.life
      let alpha = Math.min(1, left * 1.6)
      if (spark.crackle && left < 0.45 && Math.random() < 0.5) alpha = 0
      if (alpha > 0) stroke(spark.previousX, spark.previousY, spark.x, spark.y, spark.colour, alpha, 1 + left * 1.4)
    }

    if (rockets.length > 0 || sparks.length > 0) {
      raf = requestAnimationFrame(frame)
    } else {
      raf = 0
      context.globalCompositeOperation = 'source-over'
      context.clearRect(0, 0, width, height)
    }
  }

  return {
    launch() {
      const still = reducedMotion.matches
      const shells = still ? 2 : 7
      for (let i = 0; i < shells; i++) {
        const burstAt = 0.1 + Math.random() * 0.34
        rockets.push({
          x: 0.14 + Math.random() * 0.76,
          y: 1.02,
          vx: (Math.random() - 0.5) * 0.08,
          // Fast enough to coast up to its height against the pull.
          vy: -Math.sqrt(2 * GRAVITY * 0.35 * (1.02 - burstAt)) - 0.55,
          burstAt,
          colour: COLOURS[Math.floor(Math.random() * COLOURS.length)],
          delay: i * (still ? 0.5 : 0.16 + Math.random() * 0.14),
        })
      }
      if (!raf) {
        last = performance.now()
        raf = requestAnimationFrame(frame)
      }
    },
    dispose() {
      cancelAnimationFrame(raf)
      raf = 0
      observer.disconnect()
    },
  }
}
