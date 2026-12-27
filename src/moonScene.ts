// The Moon: a full-screen shader for its ground, the black sky and the Earth, and the landing site that stands on it.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Site } from './sites.ts'

export const LOW_SUN = new THREE.Vector3(-0.8, 0.24, 0.55).normalize() // near the pole it never gets high

export const moonShader = /* glsl */ `
precision highp float;
uniform vec3 uCam, uRight, uUp, uForward, uSun;
uniform sampler2D uNoise;
varying vec2 vNdc;

const float R = 1737400.0;
const vec3 EARTH = vec3(-0.42, 0.17, -0.89);

// Distances to the ground, written to stay exact in 32-bit floats.
float reach(float h, float up) {
  float b = (R + h) * up;
  float c = h * (2.0 * R + h);
  float d = b * b - c;
  if (d < 0.0 || b > 0.0) return -1.0;
  return c / (-b + sqrt(d));
}

vec3 hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}

// Slope of a layer of craters, about one in every second cell: a bowl with a raised rim that fades out around it.
vec2 craters(vec2 p, float size) {
  vec2 q = p / size;
  vec2 cell = floor(q);
  vec2 slope = vec2(0.0);
  for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) {
    vec2 c = cell + vec2(float(x), float(y));
    vec3 h = hash(mod(c, 4096.0) + size * 0.013);
    if (h.z < 0.5) continue;
    float wide = mix(0.1, 0.36, h.z * h.z * h.x);
    vec2 d = q - c - 0.5 - (h.xy - 0.5) * 0.9;
    float r = length(d) / wide;
    if (r > 1.7) continue;
    float s = r < 1.0 ? 1.5 * r * r * smoothstep(1.05, 0.85, r) : -0.75 * smoothstep(0.98, 1.1, r) * pow(1.7 - r, 2.0) / 0.4;
    slope += normalize(d + 1e-5) * s * mix(0.25, 0.75, h.y);
  }
  return slope;
}

vec2 gX, gY;
// Fades out before it is so small on the screen that the repeats show
vec4 tex(vec2 p, float size);
vec4 soft(vec2 p, float size, float pixel) { return mix(vec4(0.5), tex(p, size), smoothstep(90.0, 400.0, size / pixel)); }
vec4 tex(vec2 p, float size) { return textureGrad(uNoise, p / size, gX / size, gY / size); }

vec3 ground(vec2 p, vec3 dir, float dist) {
  // Craters come in every size. Only the ones a few pixels wide and up are worked out, each layer fading in as it comes close enough.
  float pixel = max(length(gX), length(gY)) * 0.6 + min(length(gX), length(gY)) * 0.4;
  float level = max(log(pixel * 7.0 / 5.0) / log(3.7), 0.0);
  float first = floor(level);
  vec2 slope = vec2(0.0);
  for (int i = 0; i < 5; i++) {
    float k = first + float(i);
    if (k > 8.0) break;
    float size = 5.0 * pow(3.7, k);
    float fade = i == 0 ? 1.0 - (level - first) : 1.0;
    fade *= mix(1.0, smoothstep(size * 0.4, size * 1.3, length(p)), step(1.5, k)); // level ground at the site
    float a = k * 1.9; // every layer turned another way, so no rows show
    mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a));
    slope += craters(turn * p + size * vec2(0.31, 0.17) * k, size) * turn * fade;
  }
  vec4 broad = tex(p, 260000.0), mid = soft(p, 21000.0, pixel), near = soft(p, 900.0, pixel), fine = soft(p, 45.0, pixel), grit = soft(p, 3.1, pixel);
  slope += ((mid.xy - 0.5) * 0.4 + (near.xy - 0.5) * 0.35) * smoothstep(100.0, 5000.0, length(p)) + (fine.xy - 0.5) * 0.35 + (grit.xy - 0.5) * 0.5 * smoothstep(500.0, 60.0, dist);
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  // Moon dust throws light back the way it came, so it looks flat with the sun behind the camera
  float sun = max(dot(n, uSun), 0.0);
  float light = sun / (sun + max(dot(n, -dir), 0.15)) * 1.25 + sun * 0.4;
  float albedo = 0.17 + 0.09 * (mid.z - 0.5) + 0.05 * (fine.z - 0.5) + 0.05 * (near.w - 0.5);
  albedo *= mix(1.0, 0.62, smoothstep(0.52, 0.66, broad.x)); // the dark plains
  return vec3(1.0, 0.975, 0.94) * albedo * (light * 1.9 + 0.012);
}

float hash3(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

void main() {
  vec3 dir = normalize(uForward + uRight * vNdc.x + uUp * vNdc.y);
  float h = max(uCam.y, 1.0);
  float t = reach(h, dir.y);
  vec2 at = uCam.xz + dir.xz * max(t, 0.0);
  gX = dFdx(at);
  gY = dFdy(at);
  vec3 color = vec3(0.0);

  // Hills on the horizon, until the ship is far above them
  vec2 side = normalize(dir.xz + 1e-6);
  float turn = atan(side.y, side.x) / 6.28318;
  vec2 along = vec2(turn * 1.0 + 0.13, 0.37);
  float ridge = textureLod(uNoise, along, 3.0).r * 0.06 + textureLod(uNoise, along * 4.0, 2.0).g * 0.016 + textureLod(uNoise, along * 16.0, 1.0).b * 0.004 - 0.026;
  float low = 1.0 - smoothstep(300.0, 5000.0, h);
  float dip = sqrt(2.0 * h / R);
  float hill = (dir.y + dip) / max(ridge * low, 1e-5);

  if (t > 0.0) color = ground(at, dir, t);
  else if (ridge * low > 0.0005 && hill < 1.0) {
    float s = textureLod(uNoise, vec2(turn * 5.0, dir.y * 6.0), 1.0).g - 0.5 + (textureLod(uNoise, vec2(turn * 21.0, dir.y * 30.0), 0.0).r - 0.5) * 0.6;
    float facing = clamp(dot(-side, normalize(uSun.xz)) * 0.55 + 0.35 + s * 0.9, 0.0, 1.0);
    color = vec3(1.0, 0.975, 0.94) * (0.012 + 0.2 * facing);
  } else {
    vec3 cell = floor(dir * 190.0);
    vec3 off = fract(dir * 190.0) - 0.5;
    color = vec3(step(0.9965, hash3(cell)) * smoothstep(0.28, 0.0, length(off)) * 0.5);
    color += vec3(1.0, 0.97, 0.92) * smoothstep(0.99994, 0.99997, dot(dir, uSun)) * 60.0;
    // The Earth, drawn a little larger than it is
    vec3 e = normalize(EARTH);
    vec3 ex = normalize(cross(vec3(0.0, 1.0, 0.0), e)), ey = cross(e, ex);
    vec2 d = vec2(dot(dir, ex), dot(dir, ey)) / 0.03;
    float r2 = dot(d, d);
    if (dot(dir, e) > 0.0 && r2 < 1.15) {
      vec3 n = normalize(ex * d.x + ey * d.y - e * sqrt(max(0.0, 1.0 - r2)));
      float day = smoothstep(-0.1, 0.5, dot(n, uSun));
      vec2 m = d / (1.0 + 0.6 * sqrt(max(0.0, 1.0 - r2))) * 0.35;
      float cloud = smoothstep(0.5, 0.72, textureLod(uNoise, m + 0.2, 1.0).r * 0.6 + textureLod(uNoise, m * 3.0, 1.0).g * 0.4);
      float land = smoothstep(0.56, 0.6, textureLod(uNoise, m * 0.7 + 0.6, 1.0).b);
      vec3 face = mix(mix(vec3(0.02, 0.09, 0.26), vec3(0.14, 0.15, 0.06), land), vec3(0.85), cloud);
      float edge = smoothstep(1.0, 0.94, r2);
      color = mix(color * smoothstep(1.0, 1.02, r2), face * day * 1.3 + vec3(0.1, 0.25, 0.6) * pow(max(r2, 0.0), 4.0) * day * 0.5, edge);
      color += vec3(0.1, 0.25, 0.6) * day * smoothstep(1.15, 1.0, r2) * (1.0 - edge) * 0.4;
    }
  }
  gl_FragColor = vec4(color, 1.0);
}`

/** Flat ground that catches the shadow, rocks, and lights around the landing site. */
export function buildMoonSite(): Site {
  const group = new THREE.Group()
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.93 }))
  ground.receiveShadow = true
  ground.renderOrder = -10
  const floor = new THREE.Mesh(ground.geometry, new THREE.MeshBasicMaterial({ colorWrite: false })) // only hides what is below
  floor.renderOrder = -500
  floor.position.y = -0.05
  group.add(ground, floor)

  const shape = new THREE.IcosahedronGeometry(1, 1)
  const p = shape.getAttribute('position')
  for (let i = 0; i < p.count; i++) { // the same dent for the same corner, so it stays closed
    const k = 0.78 + 0.3 * Math.abs(Math.sin(p.getX(i) * 7.1 + p.getY(i) * 3.3 + p.getZ(i) * 5.7))
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.7, p.getZ(i) * k)
  }
  shape.computeVertexNormals()
  const rocks = new THREE.InstancedMesh(shape, new THREE.MeshStandardMaterial({ color: 0x77746f, roughness: 1, flatShading: true }), 700)
  const at = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0)
  for (let i = 0; i < rocks.count; i++) {
    const a = Math.random() * Math.PI * 2, far = 26 + 620 * Math.random() ** 1.6
    const size = 0.15 + 1.6 * Math.random() ** 7
    q.setFromAxisAngle(up, Math.random() * 7)
    rocks.setMatrixAt(i, at.compose(new THREE.Vector3(Math.cos(a) * far, size * 0.2, Math.sin(a) * far), q, new THREE.Vector3(size, size * (0.6 + Math.random() * 0.5), size)))
  }
  rocks.castShadow = rocks.receiveShadow = true
  group.add(rocks)

  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 3.2, 3.6) })
  const poles: THREE.BufferGeometry[] = [], heads: THREE.BufferGeometry[] = []
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2, x = Math.cos(a) * 40, z = Math.sin(a) * 40
    poles.push(new THREE.CylinderGeometry(0.06, 0.06, 1.3, 6).translate(x, 0.65, z))
    heads.push(new THREE.SphereGeometry(0.35, 10, 8).translate(x, 1.5, z))
  }
  group.add(new THREE.Mesh(mergeGeometries(poles), rocks.material), new THREE.Mesh(mergeGeometries(heads), lamp))
  return {
    group,
    update(_close, _back, time) { lamp.color.setRGB(0.5, 3.2, 3.6).multiplyScalar(0.55 + 0.45 * Math.sin(time * 3)) },
    hide(eye) { group.visible = eye < 12_000 },
  }
}
