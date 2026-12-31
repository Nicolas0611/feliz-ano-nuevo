import * as THREE from 'three'
/**
 * The size of the tree in its own units: the foot is at y = 0 and the tip at
 * `height`. `reach` is how far the widest turn of glass stands out from the
 * axis, and `top` is where the star ends.
 */
export const TREE = { radius: 0.37, height: 1, reach: 0.47, top: 1.075 }

/** How many times the ribbon winds round the cone from tip to foot. */
const TURNS = 4.25
/** Steps along the ribbon, and round its cross-section. */
const ALONG = 560
const AROUND = 22
/** How thick the glass of the ribbon is. */
const THICKNESS = 0.04

const centre = new THREE.Vector3()
const ahead = new THREE.Vector3()
const down = new THREE.Vector3()
const tangent = new THREE.Vector3()
const outward = new THREE.Vector3()

/** The middle of the glass, `s` of the way down from the tip and `v` of the way across from its upper edge. */
function ribbonCentre(s: number, v: number, target: THREE.Vector3): THREE.Vector3 {
  const { radius, height } = TREE
  const pitch = height / TURNS
  const angle = s * TURNS * Math.PI * 2
  // The band is narrower than one turn, so the cone shows in the gap, and it flares out at its lower edge.
  const y = Math.max(height * (1 - s) - v * pitch * 0.78, -0.05)
  const cone = radius * (1 - y / height)
  const flare = 0.07 * Math.pow(v, 1.3) * Math.min(1, s * 4)
  const r = cone * 0.94 + flare + 0.02
  return target.set(Math.cos(angle) * r, y, Math.sin(angle) * r)
}

/**
 * The ribbon as a solid: its cross-section is a flattened oval, wide across
 * the band and THICKNESS deep, so the glass has rounded edges to catch light.
 */
function createRibbonGeometry(): THREE.BufferGeometry {
  const positions = new Float32Array((ALONG + 1) * AROUND * 3)
  let offset = 0
  for (let i = 0; i <= ALONG; i++) {
    const s = i / ALONG
    // The glass thins to nothing at the tip and at the foot.
    const depth = (THICKNESS / 2) * Math.min(1, s * 7, (1 - s) * 14 + 0.25)
    for (let j = 0; j < AROUND; j++) {
      const turn = (j / AROUND) * Math.PI * 2
      const c = Math.cos(turn)
      // Squarer than an ellipse: flat faces, round edges.
      const across = 0.5 + 0.5 * Math.sign(c) * Math.pow(Math.abs(c), 0.55)
      const lift = Math.sin(turn) * depth

      ribbonCentre(s, across, centre)
      ribbonCentre(Math.min(1, s + 0.002), across, ahead)
      ribbonCentre(s, Math.min(1, across + 0.02), down)
      tangent.subVectors(ahead, centre)
      outward.subVectors(down, centre).cross(tangent).normalize()
      if (outward.x * centre.x + outward.z * centre.z < 0) outward.negate()

      positions[offset++] = centre.x + outward.x * lift
      positions[offset++] = centre.y + outward.y * lift
      positions[offset++] = centre.z + outward.z * lift
    }
  }

  const indices: number[] = []
  for (let i = 0; i < ALONG; i++) {
    for (let j = 0; j < AROUND; j++) {
      const next = (j + 1) % AROUND
      const a = i * AROUND + j
      const b = i * AROUND + next
      const c = (i + 1) * AROUND + j
      const d = (i + 1) * AROUND + next
      indices.push(a, c, b, b, c, d)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

/**
 * A place on the outer face of the glass where a flake of snow could rest,
 * `s` of the way down from the tip (0..0.985) and `v` of the way across the
 * band from its upper edge (0..0.97). Writes the point and the way the glass
 * faces there, both in the tree's own coordinates.
 */
export function ribbonRest(s: number, v: number, target: THREE.Vector3, normal: THREE.Vector3): void {
  const depth = (THICKNESS / 2) * Math.min(1, s * 7, (1 - s) * 14 + 0.25)
  // The same cross-section the geometry is built from, on its outer side.
  const lift = depth * Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(2 * v - 1), 2 / 0.55)))
  ribbonCentre(s, v, centre)
  ribbonCentre(Math.min(1, s + 0.002), v, ahead)
  ribbonCentre(s, Math.min(1, v + 0.02), down)
  tangent.subVectors(ahead, centre)
  normal.subVectors(down, centre).cross(tangent).normalize()
  if (normal.x * centre.x + normal.z * centre.z < 0) normal.negate()
  target.copy(centre).addScaledVector(normal, lift)
}

/**
 * Adds a thin film to a material: a band of colour that drifts with the angle
 * of view, strongest where the surface turns away. This is what makes the
 * glass read as iridescent whatever it happens to be reflecting.
 */
function addThinFilm(material: THREE.MeshPhysicalMaterial, strength: number, bands: number): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFilmStrength = { value: strength }
    shader.uniforms.uFilmBands = { value: bands }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uFilmStrength;\nuniform float uFilmBands;')
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        {
          float filmFacing = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
          float filmPhase = filmFacing * uFilmBands + vViewPosition.y * 0.7 + vViewPosition.x * 0.35;
          vec3 film = 0.5 + 0.5 * cos(6.2832 * (filmPhase + vec3(0.0, 0.33, 0.67)));
          totalEmissiveRadiance += film * film * pow(1.0 - filmFacing, 1.4) * uFilmStrength;
        }`,
      )
  }
  material.customProgramCacheKey = () => `thin-film-${strength}-${bands}`
}

/** The tree: an iridescent mirror cone wrapped in a spiral of thick glass, with a star on top. */
export function createCrystalTree(): THREE.Group {
  const glass = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    metalness: 0,
    roughness: 0.2,
    transmission: 1,
    thickness: 0.3,
    ior: 1.5,
    dispersion: 7,
    attenuationColor: '#bcd0ff',
    attenuationDistance: 0.9,
    iridescence: 1,
    iridescenceIOR: 1.8,
    iridescenceThicknessRange: [240, 900],
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    specularIntensity: 1,
    envMapIntensity: 1.7,
  })
  addThinFilm(glass, 0.55, 1.6)

  const mirror = new THREE.MeshPhysicalMaterial({
    color: '#aeb8cc',
    metalness: 1,
    roughness: 0.1,
    iridescence: 1,
    iridescenceIOR: 2.1,
    iridescenceThicknessRange: [320, 1100],
    envMapIntensity: 1.5,
  })
  addThinFilm(mirror, 0.75, 2.4)

  const tree = new THREE.Group()
  const ribbon = new THREE.Mesh(createRibbonGeometry(), glass)
  const core = new THREE.Mesh(new THREE.ConeGeometry(TREE.radius * 0.86, TREE.height * 0.96, 96, 24), mirror)
  core.position.y = (TREE.height * 0.96) / 2
  const star = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.024),
    new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
  )
  star.position.y = TREE.height + 0.03
  star.scale.y = 1.7
  tree.add(core, ribbon, star)
  return tree
}
