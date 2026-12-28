// Real land around the two launch sites: photos in six nested squares, from the pad out to 9,400 km.
// USGS and USDA took the near ones from the air. NASA's Landsat and Blue Marble show Mexico and the rest of the world. All are free to use.
// The pad is at x = 0. The alpha channel is 1 on land and 0.5 on water.
import * as THREE from 'three'
import { COAST_X, VEHICLES } from './vehicles.ts'

const SQUARES = [[-300, 3072], [-300, 10240], [-300, 32768], [0, 262144], [0, 1572864], [0, 9437184]] // metres: middle x, half width

// shore: where the real shore crosses z = 0. The land just east of the pad is stretched so it lies at COAST_X.
// spot: x, z and radius of the other place that needs level ground. The road from the pad ends there.
export const PLACES = {
  cape: { shore: 943.5, spot: new THREE.Vector3(VEHICLES.falcon.target.x, 0, 60) }, // landing pad
  texas: { shore: 424.5, spot: new THREE.Vector3(-385, -130, 60) }, // assembly buildings
}
export type Place = keyof typeof PLACES

/** GLSL: the photo at a point in rgb and its land in a, times how far the photo covers that point, which goes to `cover`. */
export const landShader = /* glsl */ `
uniform sampler2D uLand[${SQUARES.length}];
uniform float uPhoto, uShore;
uniform vec3 uSpot;
vec4 photo(vec2 p, vec2 gX, vec2 gY, out float cover) {
  vec2 q = vec2(p.x + (uShore - ${COAST_X.toFixed(1)}) * smoothstep(0.0, ${COAST_X.toFixed(1)}, p.x), -p.y);
  vec2 flip = vec2(1.0, -1.0);
  vec4 sum = vec4(0.0);
  float rest = 1.0;
${SQUARES.map(([x, half], i) => `  if (rest > 0.0) {
    vec2 at = (q - vec2(${x.toFixed(1)}, 0.0)) / ${(half * 2).toFixed(1)};
    float part = rest * smoothstep(0.5, 0.45, max(abs(at.x), abs(at.y)));
    if (part > 0.0) sum += part * textureGrad(uLand[${i}], at + 0.5, gX * flip / ${(half * 2).toFixed(1)}, gY * flip / ${(half * 2).toFixed(1)});
    rest -= part;
  }
`).join('')}  cover = 1.0 - rest;
  return sum;
}
`

export function loadLand(place: Place): Promise<THREE.Texture[]> {
  const loader = new THREE.TextureLoader()
  return Promise.all(SQUARES.map(async (_, i) => {
    const t = await loader.loadAsync(new URL(`./land/${place}/${i}.webp`, import.meta.url).href)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    return t
  }))
}
