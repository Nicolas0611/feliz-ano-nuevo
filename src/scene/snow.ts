import * as THREE from 'three'

/** What moves the air, apart from the weather: the whirl under a held pointer, and how stirred up everything is. */
export interface Wind {
  /** A point on the line the pointer is on (the camera) and the direction of that line. */
  origin: THREE.Vector3
  axis: THREE.Vector3
  /** Angular speed of the whirl round that line, radians per second. */
  spin: number
  /** 0..1, how established the whirl is. */
  amount: number
  /** How churned up the air is, 0..1 and a little beyond after a gust. */
  energy: number
}

/** How the camera frames the scene: it sits `distance` in front of the origin, looking at it. */
export interface View {
  distance: number
  /** tan of half the vertical field of view. */
  tanHalf: number
  aspect: number
  /** Size of one CSS pixel on the plane through the origin, in world units. */
  worldPerPixel: number
}

/** The slab of air the snow falls through, along the line of sight. The camera is in front of FRONT. */
const BACK = -9
const FRONT = 3.5
/** Flakes live a little past the edge of the picture, so none pops in or out in view. */
const EDGE = 1.1
/** How quickly a flake takes on the speed of the air around it, per second. */
const DRAG = 2.2
/** A flake touching the tree gets this many chances a second to stay on it. */
const LANDING_RATE = 1.6
/** Radius of the eye of the whirl. Beyond it the whirl dies off quickly. */
const CORE = 0.75
/** How hard the whirl draws flakes toward its line, per second. */
const INWARD = 1.7

/**
 * Snow over the whole picture. Every flake is a small lit ball, one instance
 * each, falling at its own speed and pulled toward the speed of the air at
 * its position.
 *
 * A flake's place is kept as a share of the picture at its depth (-1..1 across
 * and up, whatever the depth), so the snow fills the frame evenly from the
 * nearest flake to the farthest and a flake that leaves by one edge comes back
 * in by the opposite one.
 */
export class SnowFall {
  readonly mesh: THREE.InstancedMesh
  readonly count: number

  /** Per flake: across (-EDGE..EDGE), up (-EDGE..EDGE), depth (BACK..FRONT). */
  private readonly place: Float32Array
  /** Per flake: velocity in world units per second. */
  private readonly velocity: Float32Array
  private readonly fall: Float32Array
  private readonly seed: Float32Array
  /** Radius in CSS pixels, as seen on the plane through the origin. */
  private readonly size: Float32Array
  private readonly geometry: THREE.BufferGeometry
  private readonly material: THREE.MeshStandardMaterial
  private view: View = { distance: 14, tanHalf: 0.18, aspect: 1.6, worldPerPixel: 0.005 }
  /** A cone the flakes go round: foot at (x, y, z), `scale` tall. Scale 0 means there is none. */
  private readonly obstacle = { x: 0, y: 0, z: 0, scale: 0, radius: 0.47 }

  /**
   * Called when a flake touching the tree might stay on it, with the point of
   * contact. Answer true to take the flake: it then starts again from the top.
   */
  onLand?: (x: number, y: number, z: number) => boolean

  constructor(count: number) {
    this.count = count
    this.place = new Float32Array(count * 3)
    this.velocity = new Float32Array(count * 3)
    this.fall = new Float32Array(count)
    this.seed = new Float32Array(count)
    this.size = new Float32Array(count)

    this.geometry = new THREE.IcosahedronGeometry(1, 1)
    this.material = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.55,
      metalness: 0,
      // Snow lets light through, so the side away from the lamp never goes fully dark.
      emissive: '#8fa3d6',
      emissiveIntensity: 0.08,
      envMapIntensity: 0.7,
    })
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, count)
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mesh.frustumCulled = false

    const shade = new THREE.Color()
    for (let i = 0; i < count; i++) {
      const j = i * 3
      this.place[j] = (Math.random() * 2 - 1) * EDGE
      this.place[j + 1] = (Math.random() * 2 - 1) * EDGE
      this.place[j + 2] = BACK + Math.random() * (FRONT - BACK)
      this.seed[i] = Math.random()
      // Fine flakes, a few of them a little fuller. The fuller ones fall faster.
      const big = Math.random() < 0.08
      this.size[i] = big ? 1.5 + Math.random() * 0.7 : 0.65 + Math.random() * 0.7
      this.fall[i] = (0.15 + Math.random() * 0.17) * (big ? 1.3 : 1)
      // Flakes at the back are a little dimmer, as through a depth of air.
      const near = (this.place[j + 2] - BACK) / (FRONT - BACK)
      this.mesh.setColorAt(i, shade.setScalar(0.28 + 0.62 * near * near))
    }
    this.writeInstances()
  }

  setView(view: View): void {
    this.view = { ...view }
  }

  /** The flakes go round a cone with its foot at (x, y, z): `scale` tall and `radius × scale` wide at the foot. */
  setObstacle(x: number, y: number, z: number, scale: number, radius: number): void {
    this.obstacle.x = x
    this.obstacle.y = y
    this.obstacle.z = z
    this.obstacle.scale = scale
    this.obstacle.radius = radius
  }

  /** A puff of air along a line of sight: flakes near the line are pushed away from it. */
  puff(origin: THREE.Vector3, axis: THREE.Vector3, strength: number): void {
    const { place, velocity, seed } = this
    const { distance, tanHalf, aspect } = this.view
    for (let i = 0; i < this.count; i++) {
      const j = i * 3
      const z = place[j + 2]
      const half = (distance - z) * tanHalf
      const rx = place[j] * half * aspect - origin.x
      const ry = place[j + 1] * half - origin.y
      const rz = z - origin.z
      const along = rx * axis.x + ry * axis.y + rz * axis.z
      const px = rx - along * axis.x
      const py = ry - along * axis.y
      const pz = rz - along * axis.z
      const reach2 = px * px + py * py + pz * pz
      const reach = Math.sqrt(reach2) + 1e-4
      const push = (strength * (0.7 + 0.6 * seed[i])) / (1 + reach2 * 1.6)
      velocity[j] += (px / reach) * push
      velocity[j + 1] += (py / reach) * push + push * 0.25
      velocity[j + 2] += (pz / reach) * push
    }
  }

  /** A gust from below that lifts every flake, each a little differently. */
  lift(strength: number): void {
    const { velocity, seed } = this
    for (let i = 0; i < this.count; i++) {
      const j = i * 3
      const turn = seed[i] * 97
      velocity[j] += Math.sin(turn) * strength * 0.45
      velocity[j + 1] += strength * (0.55 + 0.9 * seed[i])
      velocity[j + 2] += Math.cos(turn * 1.3) * strength * 0.3
    }
  }

  /** Advances every flake by dt seconds. `time` is in seconds; `calm` scales the idle sway, 0..1. */
  step(dt: number, time: number, wind: Wind, calm: number): void {
    const { place, velocity, fall, seed, obstacle } = this
    const { distance, tanHalf, aspect } = this.view
    const { origin, axis } = wind
    const whirl = wind.amount > 0.001
    const turbulence = Math.min(wind.energy, 1.6) * 0.9
    // The weather: a breeze that wanders from one side to the other.
    const breeze = calm * (0.09 * Math.sin(time * 0.17) + 0.05 * Math.sin(time * 0.41 + 1.3))
    const span = FRONT - BACK
    const landing = this.onLand ? LANDING_RATE * dt : 0

    for (let i = 0; i < this.count; i++) {
      let landed = false
      const j = i * 3
      let pz = place[j + 2]
      let half = (distance - pz) * tanHalf
      let px = place[j] * half * aspect
      let py = place[j + 1] * half
      let vx = velocity[j]
      let vy = velocity[j + 1]
      let vz = velocity[j + 2]
      const phase = seed[i] * 6.2832

      // The speed of the air here.
      let ux = breeze + calm * 0.08 * Math.sin(time * 0.7 + phase + py * 1.3)
      let uy = -fall[i]
      let uz = calm * 0.04 * Math.cos(time * 0.5 + phase * 1.7)

      if (turbulence > 0.01) {
        ux += turbulence * (Math.sin(1.9 * py + time * 1.1 + phase) + Math.cos(2.3 * pz - time * 0.7)) * 0.5
        uy += turbulence * (Math.sin(2.1 * pz + time * 0.9 + phase) + Math.cos(1.7 * px + time * 1.3)) * 0.4
        uz += turbulence * (Math.sin(2.3 * px - time * 0.8 + phase) + Math.cos(1.5 * py + time)) * 0.4
      }

      if (whirl) {
        const rx = px - origin.x
        const ry = py - origin.y
        const rz = pz - origin.z
        const along = rx * axis.x + ry * axis.y + rz * axis.z
        const ox = rx - along * axis.x
        const oy = ry - along * axis.y
        const oz = rz - along * axis.z
        const reach2 = ox * ox + oy * oy + oz * oz
        const hold = wind.amount / (1 + reach2 / (CORE * CORE))
        // Round the line and in toward it. The pull inward is what keeps the flakes from being
        // flung out: where it balances their swing they settle into a ring that turns round the pointer.
        const round = wind.spin * hold
        const draw = hold * INWARD
        ux += round * (axis.y * oz - axis.z * oy) - ox * draw
        uy += round * (axis.z * ox - axis.x * oz) - oy * draw + fall[i] * hold
        uz += round * (axis.x * oy - axis.y * ox) - oz * draw
      }

      // Lighter flakes follow the air more closely than heavy ones.
      const follow = Math.min(1, DRAG * (1.4 - 0.8 * seed[i]) * dt)
      vx += (ux - vx) * follow
      vy += (uy - vy) * follow
      vz += (uz - vz) * follow
      px += vx * dt
      py += vy * dt
      pz += vz * dt

      // Round the tree, not through it.
      if (obstacle.scale > 0) {
        const up = (py - obstacle.y) / obstacle.scale
        if (up > -0.03 && up < 1.06) {
          const cone = (obstacle.radius * (1 - Math.min(up, 1)) + 0.04) * obstacle.scale
          const ax = px - obstacle.x
          const az = pz - obstacle.z
          const from2 = ax * ax + az * az
          if (from2 < cone * cone) {
            const from = Math.sqrt(from2) + 1e-5
            const nx = ax / from
            const nz = az / from
            px = obstacle.x + nx * cone
            pz = obstacle.z + nz * cone
            // Some of the flakes that touch the tree stay on it.
            if (up > 0.04 && Math.random() < landing) landed = this.onLand!(px, py, pz)
            const inward = vx * nx + vz * nz
            if (inward < 0) {
              vx -= nx * inward
              vz -= nz * inward
            }
          }
        }
      }

      // Back to a share of the picture, wrapping round every edge.
      if (pz > FRONT) pz -= span
      else if (pz < BACK) pz += span
      half = (distance - pz) * tanHalf
      let across = px / (half * aspect)
      let up = py / half
      if (landed) {
        // It stayed on the tree. Its place in the air is taken by a new flake coming in at the top.
        up = EDGE
        across = (Math.random() * 2 - 1) * EDGE
        vx = 0
        vy = 0
        vz = 0
      } else if (up < -EDGE) {
        // Out through the bottom: in again at the top, somewhere else, at its own pace.
        up += 2 * EDGE
        across = (Math.random() * 2 - 1) * EDGE
        vx = 0
        vz = 0
      } else if (up > EDGE) {
        up -= 2 * EDGE
      }
      if (across > EDGE) across -= 2 * EDGE
      else if (across < -EDGE) across += 2 * EDGE
      // A flake thrown several pictures away is simply put back inside.
      if (up < -EDGE || up > EDGE) up = (Math.random() * 2 - 1) * EDGE
      if (across < -EDGE || across > EDGE) across = (Math.random() * 2 - 1) * EDGE

      place[j] = across
      place[j + 1] = up
      place[j + 2] = pz
      velocity[j] = vx
      velocity[j + 1] = vy
      velocity[j + 2] = vz
    }

    this.writeInstances()
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
  }

  /** Copies every flake's position and size into its instance. They are balls, so no rotation is needed. */
  private writeInstances(): void {
    const { place, size } = this
    const { distance, tanHalf, aspect, worldPerPixel } = this.view
    const matrices = this.mesh.instanceMatrix.array
    for (let i = 0; i < this.count; i++) {
      const j = i * 3
      const m = i * 16
      const z = place[j + 2]
      const half = (distance - z) * tanHalf
      const scale = size[i] * worldPerPixel
      matrices[m] = scale
      matrices[m + 5] = scale
      matrices[m + 10] = scale
      matrices[m + 12] = place[j] * half * aspect
      matrices[m + 13] = place[j + 1] * half
      matrices[m + 14] = z
      matrices[m + 15] = 1
    }
    this.mesh.instanceMatrix.needsUpdate = true
  }
}
