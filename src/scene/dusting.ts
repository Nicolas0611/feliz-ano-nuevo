import * as THREE from 'three'
import { ribbonRest } from './tree.js'

/** A flake stays where it landed for this long, in seconds, before it melts away. */
const STAY_MIN = 26
const STAY_SPAN = 34
/** Share of the resting places that already hold a flake when the page opens. */
const HEAD_START = 0.3

const FREE = 0
const LANDING = 1
const RESTING = 2
const LEAVING = 3

const spot = new THREE.Vector3()
const normal = new THREE.Vector3()

/**
 * The snow that has settled on the tree: a light dusting along the turns of
 * glass, thickest at their lower rims where a flake would come to rest.
 *
 * The resting places are fixed points on the outer face of the glass, in the
 * tree's own coordinates, so the mesh is simply made a child of the tree and
 * turns, grows and travels with it. A place is empty until a falling flake
 * lands near it; the flake then swells into view, rests a while, and melts.
 */
export class Dusting {
  readonly mesh: THREE.InstancedMesh
  readonly count: number

  private readonly position: Float32Array
  private readonly size: Float32Array
  /** How much of its full size each flake is drawn at, 0..1. */
  private readonly grown: Float32Array
  private readonly stay: Float32Array
  private readonly state: Uint8Array
  private readonly geometry: THREE.BufferGeometry
  private readonly material: THREE.MeshStandardMaterial
  /** How quickly leaving flakes shrink, per second. Faster after a gust. */
  private leaveRate = 0.7

  constructor(count: number) {
    this.count = count
    this.position = new Float32Array(count * 3)
    this.size = new Float32Array(count)
    this.grown = new Float32Array(count)
    this.stay = new Float32Array(count)
    this.state = new Uint8Array(count)

    for (let i = 0; i < count; i++) {
      // More places lower down, where each turn is longer, and more toward the rim of the glass than its upper edge.
      const along = 0.07 + 0.91 * Math.sqrt(Math.random())
      const across = 0.6 + 0.37 * Math.pow(Math.random(), 0.55)
      ribbonRest(along, across, spot, normal)
      this.size[i] = 0.003 + Math.random() * 0.003
      // Sunk a little into the glass, so each reads as a small mound and not a ball balanced on it.
      spot.addScaledVector(normal, this.size[i] * 0.35)
      this.position[i * 3] = spot.x
      this.position[i * 3 + 1] = spot.y
      this.position[i * 3 + 2] = spot.z

      if (Math.random() < HEAD_START) {
        this.state[i] = RESTING
        this.grown[i] = 1
        this.stay[i] = Math.random() * (STAY_MIN + STAY_SPAN)
      }
    }

    this.geometry = new THREE.IcosahedronGeometry(1, 1)
    this.material = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.6,
      metalness: 0,
      emissive: '#8fa3d6',
      emissiveIntensity: 0.1,
      envMapIntensity: 0.6,
    })
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, count)
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.writeInstances()
  }

  /**
   * A falling flake has touched the tree at `point`, in the tree's own
   * coordinates. Returns true if it found an empty place close by and stayed.
   */
  settleNear(point: THREE.Vector3): boolean {
    const { position, state } = this
    let chosen = -1
    let nearest = Infinity
    // A handful of tries at random is enough: nobody can tell which of the nearby places it took.
    for (let attempt = 0; attempt < 10; attempt++) {
      const i = Math.floor(Math.random() * this.count)
      if (state[i] !== FREE) continue
      const j = i * 3
      const dx = position[j] - point.x
      const dy = position[j + 1] - point.y
      const dz = position[j + 2] - point.z
      const distance = dx * dx + dy * dy + dz * dz
      if (distance < nearest) {
        nearest = distance
        chosen = i
      }
    }
    if (chosen < 0) return false
    state[chosen] = LANDING
    this.stay[chosen] = STAY_MIN + Math.random() * STAY_SPAN
    return true
  }

  /** A gust: everything that had settled is blown off. */
  shake(): void {
    for (let i = 0; i < this.count; i++) {
      if (this.state[i] !== FREE) this.state[i] = LEAVING
    }
    this.leaveRate = 5
  }

  step(dt: number): void {
    const { state, grown, stay } = this
    let leaving = false
    for (let i = 0; i < this.count; i++) {
      switch (state[i]) {
        case LANDING:
          grown[i] = Math.min(1, grown[i] + dt * 1.6)
          if (grown[i] === 1) state[i] = RESTING
          break
        case RESTING:
          stay[i] -= dt
          if (stay[i] <= 0) state[i] = LEAVING
          break
        case LEAVING:
          grown[i] = Math.max(0, grown[i] - dt * this.leaveRate)
          if (grown[i] === 0) state[i] = FREE
          else leaving = true
          break
      }
    }
    // Once the gust has cleared the tree, flakes go back to melting slowly.
    if (!leaving) this.leaveRate = 0.7
    this.writeInstances()
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
  }

  private writeInstances(): void {
    const { position, size, grown } = this
    const matrices = this.mesh.instanceMatrix.array
    for (let i = 0; i < this.count; i++) {
      const j = i * 3
      const m = i * 16
      // Eased, so a flake swells in softly.
      const scale = size[i] * grown[i] * (2 - grown[i])
      matrices[m] = scale
      matrices[m + 5] = scale
      matrices[m + 10] = scale
      matrices[m + 12] = position[j]
      matrices[m + 13] = position[j + 1]
      matrices[m + 14] = position[j + 2]
      matrices[m + 15] = 1
    }
    this.mesh.instanceMatrix.needsUpdate = true
  }
}
