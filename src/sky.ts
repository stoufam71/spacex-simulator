// One full-screen shader draws the air, the curved Earth, ocean, coast and clouds, so it holds up from the pad to space.
import * as THREE from 'three'
import { landShader, loadLand, PLACES, type Place } from './land.ts'
import { COAST_X } from './vehicles.ts'

export const SUN = new THREE.Vector3(-0.62, 0.46, 0.66).normalize()

/** Tileable cloudy noise, four independent channels. Mipmaps keep it smooth in the distance. */
export function noiseTexture(size = 512): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4)
  let seed = 7
  const random = () => {
    // mulberry32: a plain linear generator repeats in power-of-two grids and shows as a weave
    seed = (seed + 0x6d2b79f5) | 0
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n
    return ((n ^ (n >>> 14)) >>> 0) / 2 ** 32
  }
  for (let c = 0; c < 4; c++) {
    const sum = new Float32Array(size * size)
    for (let cells = 4, amp = 1; cells <= size / 2; cells *= 2, amp *= 0.56) {
      const grid = Float32Array.from({ length: cells * cells }, random)
      const s = cells / size
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const gx = x * s, gy = y * s
        const ix = Math.floor(gx), iy = Math.floor(gy)
        let fx = gx - ix, fy = gy - iy
        fx = fx * fx * (3 - 2 * fx)
        fy = fy * fy * (3 - 2 * fy)
        const jx = (ix + 1) % cells, jy = (iy + 1) % cells
        const top = grid[iy * cells + ix] * (1 - fx) + grid[iy * cells + jx] * fx
        const bottom = grid[jy * cells + ix] * (1 - fx) + grid[jy * cells + jx] * fx
        sum[y * size + x] += amp * (top * (1 - fy) + bottom * fy)
      }
    }
    let lo = Infinity, hi = -Infinity
    for (const v of sum) { lo = Math.min(lo, v); hi = Math.max(hi, v) }
    for (let i = 0; i < sum.length; i++) data[i * 4 + c] = (255 * (sum[i] - lo)) / (hi - lo)
  }
  const t = new THREE.DataTexture(data, size, size)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

const fragmentShader = /* glsl */ `
precision highp float;
uniform vec3 uCam, uRight, uUp, uForward, uSun;
uniform float uTime, uGolden;
uniform sampler2D uNoise;
varying vec2 vNdc;
${landShader}
const float R = 6371000.0;
const float TOP = 90000.0;
const float CLOUDS = 2600.0;
const vec3 RAY = vec3(5.8e-6, 13.5e-6, 33.1e-6);
const float MIE = 5.0e-6;

// Distances to a shell at the given height, written to stay exact in 32-bit floats.
vec2 shell(float h, float up, float height) {
  float b = (R + h) * up;
  float c = (h - height) * (2.0 * R + h + height);
  float d = b * b - c;
  if (d < 0.0) return vec2(-1.0);
  d = sqrt(d);
  float q = b > 0.0 ? -b - d : -b + d;
  float t0 = q, t1 = c / q;
  return vec2(min(t0, t1), max(t0, t1));
}

// How far the point moves from one pixel to the next. Worked out once, so detail that cannot be seen can really be skipped.
vec2 gX, gY;
vec4 tex(vec2 p, float size) { return textureGrad(uNoise, p / size, gX / size, gY / size); }
// Two turned copies that never line up, so the tile does not show.
const mat2 TURN = mat2(0.62, 0.55, -0.55, 0.62);
vec4 loose(vec2 p, float size) {
  return (tex(p, size) + textureGrad(uNoise, TURN * p / size + 0.37, TURN * gX / size, TURN * gY / size) - 1.0) * 0.72 + 0.5;
}

// Never repeats: the tile is shifted to a new place in every patch of a much larger pattern.
vec4 varied(vec2 p, float size) {
  float patches = textureGrad(uNoise, p / (size * 11.3), vec2(0.06, 0.0), vec2(0.0, 0.06)).a * 14.0; // blurred, so the patches have smooth edges
  float i = floor(patches), f = smoothstep(0.25, 0.75, patches - i);
  vec2 at = p / size, x = gX / size, y = gY / size;
  return mix(textureGrad(uNoise, at + sin(vec2(3.0, 7.0) * i), x, y), textureGrad(uNoise, at + sin(vec2(3.0, 7.0) * (i + 1.0)), x, y), f);
}

// From orbit: whole weather systems
float weatherAt(vec2 p) {
  float n = loose(p, 1700000.0).r * 0.42 + loose(p + 129000.0, 430000.0).g * 0.33 + loose(p, 117000.0).b * 0.17 + loose(p, 31000.0).r * 0.08;
  return smoothstep(0.47, 0.68, n);
}

float cloudAt(vec2 p) {
  float high = smoothstep(60000.0, 200000.0, uCam.y);
  float open = smoothstep(2500.0, 11000.0, length(p + vec2(400.0, 0.0))); // clear sky over the site
  float c = 0.0;
  if (high < 1.0 && open > 0.0) {
    vec2 q = p + vec2(uTime * 6.0, 0.0);
    float n = varied(q, 47000.0).r * 0.55 + varied(q + 3300.0, 11000.0).g * 0.45;
    n += (loose(q, 610000.0).b - 0.5) * 0.35; // some regions are clearer than others
    if (abs(n - 0.62) < 0.2) n += (loose(q, 2300.0).b - 0.5) * 0.16; // elsewhere it is all cloud or none
    c = smoothstep(0.52, 0.72, n) * open;
  }
  if (high > 0.0) c = mix(c, weatherAt(p), high);
  return c;
}

vec3 ground(vec2 p, vec3 dir, float dist) {
  vec4 big = tex(p, 26000.0);
  // Detail fades with distance, before its repeats become visible.
  vec4 mid = mix(loose(p, 2900.0), vec4(0.5), 0.75 * smoothstep(12000.0, 50000.0, dist));
  vec4 small = vec4(0.5), fine = vec4(0.5), grit = vec4(0.5);
  if (dist < 12000.0) small = mix(loose(p, 310.0), small, smoothstep(2500.0, 12000.0, dist));
  if (dist < 6000.0) grit = mix(tex(p, 5.3), grit, smoothstep(3000.0, 6000.0, dist));
  if (dist < 1200.0) fine = mix(loose(p, 37.0), fine, smoothstep(250.0, 1200.0, dist));
  float away = length(vec2(max(abs(p.x + 550.0) - 900.0, 0.0), p.y));
  float coast = ${COAST_X.toFixed(1)} + (big.r - 0.5) * 9000.0 * smoothstep(900.0, 9000.0, abs(p.y)) + (mid.g - 0.5) * 160.0;
  float sea = p.x - coast;

  vec3 land = mix(vec3(0.045, 0.07, 0.022), vec3(0.17, 0.15, 0.085), smoothstep(0.35, 0.7, mid.r));
  float detail = (0.5 + 0.9 * small.b) * (0.62 + 0.5 * fine.r + 0.28 * grit.g);
  land *= detail;
  land = mix(land, vec3(0.05, 0.075, 0.025), 0.6 * smoothstep(0.52, 0.68, fine.g * 0.6 + small.r * 0.4));
  land = mix(land, vec3(0.30, 0.27, 0.20) * (0.75 + 0.5 * small.r), 0.75 * smoothstep(420.0, 60.0, away + (mid.b - 0.5) * 300.0));
  land = mix(land, vec3(0.52, 0.45, 0.33), smoothstep(-75.0, -25.0, sea));

  float lagoon = smoothstep(0.43, 0.40, big.g + (mid.b - 0.5) * 0.12) * smoothstep(1800.0, 4500.0, away);
  float water = max(smoothstep(-4.0, 4.0, sea), lagoon);

  float cover = 0.0;
  vec4 real = vec4(0.0);
  if (uPhoto > 0.0) {
    real = photo(p, gX, gY, cover);
    if (cover > 0.0) real /= cover;
    cover *= uPhoto;
    // Around the game's own pads and the road between them: level ground, with sand close in
    float ragged = (mid.b - 0.5) * 90.0 + (small.r - 0.5) * 50.0;
    float pads = min(length(max(abs(p) - vec2(150.0, 110.0), 0.0)), length(p - uSpot.xy) - uSpot.z);
    float verge = max(abs(p.y - 95.0) - 6.0, max(p.x - 260.0, uSpot.x - p.x));
    vec3 grass = vec3(0.075, 0.095, 0.04), sand = vec3(0.30, 0.27, 0.20);
    float dry = max(smoothstep(170.0, 120.0, pads + ragged), smoothstep(26.0, 14.0, verge + ragged * 0.15));
    float wet = smoothstep(0.85, 0.65, real.a) * (1.0 - dry);
    vec3 shown = mix(real.rgb * 1.25, grass, dry * smoothstep(0.98, 0.8, real.a));
    shown = mix(shown, sand, 0.75 * smoothstep(95.0, 25.0, pads + ragged));
    land = mix(land, shown * mix(1.0, detail, 0.75), cover);
    water = mix(water, wet, cover);
  }
  float road = smoothstep(7.0, 5.0, abs(p.y - 95.0)) * step(p.x, 260.0) * step(mix(-9000.0, uSpot.x, uPhoto), p.x);
  land = mix(land, vec3(0.09), road * smoothstep(9000.0, 2000.0, dist));
  float cloudShade = 1.0 - 0.6 * cloudAt(p + uSun.xz / uSun.y * CLOUDS);
  vec3 sunlight = vec3(1.0, 0.93, 0.82) * cloudShade;
  vec3 color = land * (sunlight * uSun.y * 1.7 + vec3(0.26, 0.34, 0.45));

  if (water > 0.0) {
    float t = uTime * 1.6;
    vec2 w = tex(p + t * vec2(0.671, 0.427), 61.0).rg + tex(p + t * vec2(-0.865, 1.038), 173.0).ba - 1.0;
    w *= 1.0 - 0.9 * smoothstep(600.0, 5000.0, dist);
    vec2 swell = (loose(p + t * 0.98, 1400.0).rg - 0.5) * (1.0 - 0.8 * smoothstep(8000.0, 40000.0, dist));
    vec3 n = normalize(vec3(w.x * 0.22 + swell.x * 0.1, 1.0, w.y * 0.22 + swell.y * 0.1));
    float facing = max(dot(-dir, n), 0.02);
    float fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
    float shallow = exp(-max(sea, 0.0) / 520.0) * (1.0 - lagoon);
    vec3 body = mix(vec3(0.006, 0.032, 0.058), vec3(0.03, 0.17, 0.17), shallow);
    body = mix(body, real.rgb, cover) * (0.35 + 0.65 * cloudShade);
    vec3 sky = mix(vec3(0.42, 0.55, 0.70), vec3(0.13, 0.27, 0.52), clamp(reflect(dir, n).y, 0.0, 1.0));
    vec3 sheen = mix(body, sky, fresnel * 0.75);
    float glint = max(dot(reflect(dir, n), uSun), 0.0);
    sheen += vec3(1.0, 0.85, 0.62) * (pow(glint, 220.0) * 5.0 + pow(glint, 18.0) * 0.10) * cloudShade;
    float surf = sin(sea * 0.09 + uTime * 0.7 + small.r * 6.0);
    sheen += 0.5 * smoothstep(0.55, 1.0, surf + small.g * 0.5) * smoothstep(75.0, 5.0, sea) * step(0.0, sea) * (1.0 - cover);
    color = mix(color, sheen, water);
  }
  return color;
}

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

void main() {
  vec3 dir = normalize(uForward + uRight * vNdc.x + uUp * vNdc.y);
  float h = max(uCam.y, 1.0);
  float mu = dot(dir, uSun);

  vec2 earth = shell(h, dir.y, 0.0);
  vec2 top = shell(h, dir.y, TOP);
  bool hits = earth.x > 0.0;
  float from = h > TOP ? max(top.x, 0.0) : 0.0;
  float to = hits ? earth.x : max(top.y, 0.0);
  if (top.y < 0.0) to = from = 0.0;

  // Clouds are one curved layer with shading faked by looking toward the sun.
  vec2 layer = shell(h, dir.y, CLOUDS);
  float tc = h > CLOUDS ? layer.x : (hits ? -1.0 : layer.y);
  vec2 onLand = uCam.xz + dir.xz * earth.x, onCloud = uCam.xz + dir.xz * tc;
  vec2 landX = dFdx(onLand), landY = dFdy(onLand), cloudX = dFdx(onCloud), cloudY = dFdy(onCloud);

  vec3 color = vec3(0.0);
  if (hits) {
    gX = landX;
    gY = landY;
    color = ground(onLand, dir, earth.x);
  } else {
    vec3 cell = floor(dir * 190.0);
    vec3 at = fract(dir * 190.0) - 0.5;
    float star = step(0.9965, hash(cell)) * smoothstep(0.28, 0.0, length(at));
    color = vec3(star * 0.8) * smoothstep(15000.0, 45000.0, h);
    color += vec3(1.0, 0.95, 0.88) * smoothstep(0.99994, 0.99997, mu) * 40.0;
  }

  float reach = 260000.0 + 5.0 * max(h - TOP, 0.0); // from orbit the eye sees much farther
  if (tc > 0.0 && tc < reach) {
    vec2 p = onCloud;
    gX = cloudX;
    gY = cloudY;
    float c = cloudAt(p);
    if (c > 0.0) {
      float thick = cloudAt(p + uSun.xz * 700.0);
      float light = mix(1.0, 0.5, thick * (h > CLOUDS ? 0.7 : 1.0));
      vec3 cloud = vec3(1.0, 0.95, 0.88) * light * (h > CLOUDS ? 0.95 : 0.8) + vec3(0.06, 0.08, 0.12);
      float a = c * 0.94 * smoothstep(0.0, 1200.0, tc) * smoothstep(reach, reach * 0.346, tc);
      color = mix(color, cloud, a);
      if (!hits) to = mix(to, tc, a);
    }
  }

  // Air: single scattering with samples packed toward the camera.
  vec3 depth = vec3(0.0), glow = vec3(0.0), haze = vec3(0.0);
  float span = to - from;
  float last = 0.0;
  for (int i = 1; i <= 10; i++) {
    float f = float(i) / 10.0;
    float next = f * f;
    float dt = (next - last) * span;
    float t = from + (next + last) * 0.5 * span;
    last = next;
    float y = max((h * (2.0 * R + h) + 2.0 * t * (R + h) * dir.y + t * t) / (2.0 * R + h), 0.0);
    float air = exp(-y / 8000.0), dust = exp(-y / 1300.0);
    vec3 step = (RAY * air + MIE * dust) * dt;
    vec3 sun = exp(-(RAY * air * 8000.0 + MIE * dust * 1300.0) / uSun.y * uGolden);
    vec3 through = exp(-(depth + step * 0.5)) * sun * dt;
    glow += through * air;
    haze += through * dust;
    depth += step;
  }
  float ray = 0.0597 * (1.0 + mu * mu);
  float g = 0.78;
  float mie = 0.0796 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
  color = color * exp(-depth) + (glow * RAY * ray + haze * MIE * mie) * 15.0;
  gl_FragColor = vec4(color, 1.0);
}`

export class Sky {
  readonly mesh: THREE.Mesh
  private uniforms = {
    uCam: { value: new THREE.Vector3() },
    uRight: { value: new THREE.Vector3() },
    uUp: { value: new THREE.Vector3() },
    uForward: { value: new THREE.Vector3() },
    uSun: { value: SUN },
    uTime: { value: 0 },
    uGolden: { value: 1.5 },
    uNoise: { value: null as THREE.Texture | null },
    uLand: { value: [] as THREE.Texture[] },
    uPhoto: { value: 0 }, // 1 once the real land is loaded
    uShore: { value: 0 },
    uSpot: { value: new THREE.Vector3() },
  }
  private place: Place | null = null
  private lands: Partial<Record<Place, THREE.Texture[]>> = {}

  constructor(noise: THREE.Texture, shader = fragmentShader, sun = SUN) {
    this.uniforms.uSun.value = sun
    this.uniforms.uNoise.value = noise
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: 'varying vec2 vNdc; void main() { vNdc = position.xy; gl_Position = vec4(position.xy, 0.5, 1.0); }',
        fragmentShader: shader,
        depthTest: false,
        depthWrite: false,
      }),
    )
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -1000
  }

  /** Shows the real land around a launch site. It is painted until the photos have loaded. */
  show(place: Place) {
    if (place === this.place) return
    if (this.place) this.lands[this.place]?.forEach((t) => t.dispose()) // frees graphics memory; it uploads again when needed
    this.place = place
    const u = this.uniforms
    const ready = (land: THREE.Texture[]) => {
      this.lands[place] = land
      if (this.place !== place) return
      u.uLand.value = land
      u.uShore.value = PLACES[place].shore
      u.uSpot.value.copy(PLACES[place].spot)
      u.uPhoto.value = 1
    }
    u.uPhoto.value = 0
    const land = this.lands[place]
    if (land) ready(land)
    else loadLand(place).then(ready, () => {}) // the painted land stays if it fails
  }

  /** lift: metres the sky is seen from above the camera. */
  update(camera: THREE.PerspectiveCamera, time: number, lift = 0) {
    const u = this.uniforms
    const tan = Math.tan((camera.fov * Math.PI) / 360)
    camera.updateMatrixWorld()
    camera.matrixWorld.extractBasis(u.uRight.value, u.uUp.value, u.uForward.value)
    u.uRight.value.multiplyScalar(tan * camera.aspect)
    u.uUp.value.multiplyScalar(tan)
    u.uForward.value.negate()
    u.uCam.value.copy(camera.position)
    u.uCam.value.y += lift
    u.uTime.value = time
  }
}
