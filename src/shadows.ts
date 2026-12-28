import * as THREE from 'three'

// three.js looks shadows up by world position. In orbit that is over a million metres from the origin, where the graphics card
// can only tell places 12 cm apart, so the shadows jump about. This looks them up from the camera instead, where the numbers are small.
const lookup = 'directionalShadowMatrix[ i ] * shadowWorldPosition'
if (!THREE.ShaderChunk.shadowmap_vertex.includes(lookup)) throw new Error('three.js changed its shadow shader: update shadows.ts')
THREE.ShaderChunk.shadowmap_vertex = THREE.ShaderChunk.shadowmap_vertex.replace(lookup,
  'directionalShadowMatrix[ i ] * ( mvPosition + viewMatrix * vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0.0 ) )')

/** Every light that casts shadows needs this, with the camera its scene is seen through. */
export function castShadows(light: THREE.DirectionalLight, camera: THREE.Camera) {
  light.castShadow = true
  const { shadow } = light, update = shadow.updateMatrices.bind(shadow)
  shadow.updateMatrices = (from) => {
    update(from)
    shadow.matrix.multiply(camera.matrixWorld)
  }
}
