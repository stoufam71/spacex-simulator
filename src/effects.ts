// Exhaust, smoke, fire and debris.
import * as THREE from 'three'
import { buildSatellite, SLOT, type Place } from './rockets.ts'
import { inOrbit, type State } from './sim.ts'
import { VEHICLES } from './vehicles.ts'

export class Plume {
  readonly group = new THREE.Group()
  private layers: THREE.ShaderMaterial[] = []

  constructor(noise: THREE.Texture, inner: THREE.Color, outer: THREE.Color) {
    const geometry = new THREE.CylinderGeometry(1, 1, 1, 40, 48, true).translate(0, -0.5, 0)
    // Wide soft flame, bright body, hot core with shock diamonds
    for (const [width, length, gain, sharp, core] of [[1.45, 1, 0.3, 1.6, 0], [1, 0.8, 0.7, 1.8, 0], [0.55, 0.5, 1.5, 1.4, 1]]) {
      const material = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uPower: { value: 0 }, uAir: { value: 1 }, uRadius: { value: 1 }, uLength: { value: 1 },
          uShape: { value: new THREE.Vector4(width, length, gain, sharp) }, uCore: { value: core },
          uInner: { value: inner }, uOuter: { value: outer }, uNoise: { value: noise },
        },
        vertexShader: /* glsl */ `
          uniform float uTime, uAir, uRadius, uLength, uPower;
          uniform vec4 uShape;
          varying vec3 vNormalV, vView;
          varying float vT, vA;
          void main() {
            float t = -position.y;
            float thin = 1.0 - uAir;
            // Thick air squeezes the flame, thin air lets it balloon
            float low = 1.0 + 0.35 * sin(min(t * 9.0, 3.14)) * (1.0 - t) - 0.35 * t;
            float high = 1.0 + 11.0 * pow(t, 0.62);
            float r = uRadius * uShape.x * mix(low, high, thin * thin * thin);
            r *= 1.0 + 0.05 * sin(uTime * 47.0 + t * 30.0) * t;
            vec3 p = vec3(position.x * r, -t * uLength * uShape.y * (0.55 + 0.45 * uPower), position.z * r);
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            vNormalV = normalize(normalMatrix * vec3(position.x, 0.0, position.z));
            vView = normalize(-mv.xyz);
            vT = t;
            vA = atan(position.z, position.x);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTime, uPower, uAir, uCore;
          uniform vec4 uShape;
          uniform vec3 uInner, uOuter;
          uniform sampler2D uNoise;
          varying vec3 vNormalV, vView;
          varying float vT, vA;
          void main() {
            float facing = abs(dot(normalize(vNormalV), normalize(vView)));
            float edge = pow(max(facing, 1e-4), uShape.w + 1.2 * vT);
            float n = texture2D(uNoise, vec2(vA * 0.32, vT * 0.8 + uTime * -2.6)).r;
            float n2 = texture2D(uNoise, vec2(vA * 0.16 + 0.4, vT * 0.35 - uTime * 1.7)).g;
            float body = edge * smoothstep(1.0, 0.25, vT + (n - 0.5) * 0.55) * (0.55 + 0.9 * n2);
            float diamonds = 1.0 + uCore * uAir * 1.6 * pow(max(0.5 + 0.5 * cos(vT * 48.0), 0.0), 6.0) * (1.0 - vT);
            vec3 color = mix(uInner, uOuter, smoothstep(0.0, 0.55, vT + (1.0 - facing) * 0.35));
            float thin = 1.0 - uAir;
            float fade = mix(1.0, 0.045 * (1.0 - vT), thin); // spread thin up high, so the rocket shows through
            gl_FragColor = vec4(color * body * diamonds * uShape.z * fade * uPower, 1.0);
          }`,
        blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      })
      this.layers.push(material)
      const m = new THREE.Mesh(geometry, material)
      m.frustumCulled = false
      m.renderOrder = 20
      this.group.add(m)
    }
  }

  update(time: number, power: number, radius: number, length: number, altitude: number) {
    this.group.visible = power > 0.02
    const air = Math.exp(-altitude / 11_000)
    for (const { uniforms: u } of this.layers) {
      u.uTime.value = time % 100
      u.uPower.value = power
      u.uAir.value = air
      u.uRadius.value = radius
      u.uLength.value = length * (1 + 1.6 * (1 - air))
    }
  }
}

/** Gas from the small thrusters. Their valves are only ever open or shut, so a gentle push comes out as short bursts.
 * In air the gas is a narrow stream that the wind bends back, in a vacuum it spreads out wide and thin. */
export class Gas {
  readonly group = new THREE.Group()
  private material: THREE.ShaderMaterial
  private open = false
  private head = 0 // how far the gas has come out, and how far the end of the burst has followed it: 1 is the whole length
  private tail = GONE
  private length: number

  constructor(noise: THREE.Texture, places: Place[], length: number, mouth: number, strength: number) {
    this.length = length
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uNoise: { value: noise }, uTime: { value: 0 }, uHead: { value: 0 }, uTail: { value: 0 }, uThin: { value: 0 }, uWind: { value: new THREE.Vector3() },
        uLength: { value: length }, uMouth: { value: mouth }, uStrength: { value: strength },
      },
      vertexShader: /* glsl */ `
        uniform float uLength, uMouth, uThin;
        uniform vec3 uWind;
        varying vec3 vN, vV;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          float t = position.y, wide = mix(0.13, 0.6, uThin);
          float r = uMouth + wide * uLength * pow(t, mix(1.0, 0.8, uThin));
          vec4 mv = modelViewMatrix * vec4(position.x * r, t * uLength, position.z * r, 1.0);
          mv.xyz += mat3(viewMatrix) * uWind * t * t;
          vN = normalMatrix * vec3(position.x, -wide, position.z);
          vV = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform float uTime, uHead, uTail, uThin, uStrength;
        varying vec3 vN, vV;
        varying vec2 vUv;
        void main() {
          float t = vUv.y;
          float n = texture2D(uNoise, vec2(vUv.x, t * 0.6 - uTime * 3.0)).r;
          float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
          float burst = (1.0 - smoothstep(uHead - 0.25, uHead, t)) * smoothstep(uTail - 0.3, uTail, t);
          float a = edge * pow(max(1.0 - t, 0.0), mix(1.4, 2.6, uThin)) * mix(0.5 + n, 0.8 + 0.4 * n, uThin) * burst * uStrength;
          gl_FragColor = vec4(vec3(0.95, 0.98, 1.05), min(a, 0.95));
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    })
    const cone = new THREE.CylinderGeometry(1, 1, 1, 24, 14, true).translate(0, 0.5, 0)
    const up = new THREE.Vector3(0, 1, 0)
    for (const { at, way } of places) {
      const jet = new THREE.Mesh(cone, this.material)
      jet.position.copy(at)
      jet.quaternion.setFromUnitVectors(up, way.clone().normalize())
      jet.frustumCulled = false // the shader makes it far bigger than the cone it starts from
      jet.renderOrder = 12
      this.group.add(jet)
    }
  }

  /** `effort`: how hard it pushes, 0 to 1. `air`: density, kg/m³. `wind`: the way the air sweeps past, up to 1 long. */
  update(time: number, dt: number, effort: number, air = 0, wind?: THREE.Vector3) {
    const wanted = effort > 0.06 && (effort > 0.85 || (time * 2) % 1 < Math.max(0.25, effort)) // two bursts a second, longer for a harder push
    if (!wanted) this.open = false
    else if (!this.open && this.tail >= GONE) {
      this.open = true
      this.head = this.tail = 0
    }
    this.head = Math.min(GONE, this.head + dt / 0.07)
    if (!this.open) this.tail = Math.min(GONE, this.tail + dt / 0.16)
    this.group.visible = this.tail < GONE
    const u = this.material.uniforms
    u.uTime.value = time % 100
    u.uHead.value = this.head
    u.uTail.value = this.tail
    u.uThin.value = 1 - Math.min(1, air / 1.225) ** 0.35
    if (wind) u.uWind.value.copy(wind).multiplyScalar(this.length)
  }
}
const GONE = 1.3

/** Small engines at fixed places on the hull, all fired together. */
export class Nozzles {
  readonly group = new THREE.Group()
  private material: THREE.ShaderMaterial
  private power = 0

  constructor(noise: THREE.Texture, places: Place[], length: number, color: THREE.Color) {
    this.material = new THREE.ShaderMaterial({
      uniforms: { uNoise: { value: noise }, uTime: { value: 0 }, uPower: { value: 0 }, uColor: { value: color } },
      vertexShader: /* glsl */ `
        varying vec3 vN, vV;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalMatrix * normal;
          vV = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform float uTime, uPower;
        uniform vec3 uColor;
        varying vec3 vN, vV;
        varying vec2 vUv;
        void main() {
          float n = texture2D(uNoise, vec2(vUv.x, vUv.y * 0.6 - uTime * 3.0)).r;
          float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
          gl_FragColor = vec4(uColor * edge * pow(max(1.0 - vUv.y, 0.0), 2.0) * (0.5 + n) * uPower, 1.0);
        }`,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    })
    const cone = new THREE.CylinderGeometry(length * 0.2, 0.25, length, 18, 8, true).translate(0, length / 2, 0)
    const up = new THREE.Vector3(0, 1, 0)
    for (const { at, way } of places) {
      const jet = new THREE.Mesh(cone, this.material)
      jet.position.copy(at)
      jet.quaternion.setFromUnitVectors(up, way.clone().normalize())
      jet.renderOrder = 13
      this.group.add(jet)
    }
  }

  update(time: number, dt: number, power: number) {
    this.power += (power - this.power) * (1 - Math.exp(-dt / 0.08))
    this.material.uniforms.uPower.value = this.power
    this.material.uniforms.uTime.value = time % 100
    this.group.visible = this.power > 0.01
  }
}

interface Puff {
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  size: number; grow: number
  age: number; life: number
  alpha: number; heat: number; shade: number; spin: number
}

const MAX = 1500

/** The air a booster falls into, engines first: a glowing shock under the engines that streams up the hull, and vapour off the fin tips. */
export class Wake {
  readonly group = new THREE.Group()
  private glow = new THREE.Group()
  private hot: THREE.ShaderMaterial
  private vapour: THREE.ShaderMaterial
  private trails: THREE.Mesh[]

  constructor(noise: THREE.Texture, r: number, tips: THREE.Vector3[]) {
    this.hot = new THREE.ShaderMaterial({
      uniforms: { uHeat: { value: 0 }, uTime: { value: 0 }, uThin: { value: 0 }, uBurn: { value: 0 }, uLean: { value: 0 }, uNoise: { value: noise } },
      // Lengths are in hull radii
      vertexShader: /* glsl */ `
        uniform float uLean;
        varying vec3 vN, vV;
        varying vec2 vAt; // around the hull 0 to 1, height
        void main() {
          float up = max(position.y, 0.0);
          vAt = vec2(uv.x, position.y);
          vec4 mv = modelViewMatrix * vec4(position.x + uLean * up * 0.8, position.yz, 1.0); // the wind bends it to one side
          vN = normalMatrix * normal;
          vV = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uHeat, uTime, uThin, uBurn;
        uniform sampler2D uNoise;
        varying vec3 vN, vV;
        varying vec2 vAt;
        void main() {
          float up = max(vAt.y, 0.0);
          float streak = texture2D(uNoise, vec2(vAt.x * 5.0, up * 0.05 - uTime * 1.5)).r;
          float wisp = texture2D(uNoise, vec2(vAt.x * 2.0 + 0.4, up * 0.11 - uTime * 0.9)).g;
          // A thin layer glows most near its outline, where the eye looks along it, and fades out at the very edge
          float facing = abs(dot(normalize(vN), normalize(vV)));
          float layer = smoothstep(0.0, 0.6, facing) * (mix(0.07, 0.22, smoothstep(0.35, -0.15, vAt.y)) + pow(1.0 - facing, 2.2));
          float shock = smoothstep(0.35, -0.15, vAt.y);
          float torn = mix(1.0, 2.4 * smoothstep(0.38, 0.75, 0.65 * streak + 0.35 * wisp), smoothstep(0.0, 2.5, up));
          float glow = layer * mix(exp(-up / mix(1.6, 3.4, uHeat)) * torn * smoothstep(9.0, 6.0, up), (1.1 + 0.8 * wisp) * (1.0 - 0.9 * uBurn), shock);
          vec3 hot = mix(vec3(1.0, 0.36, 0.09), vec3(1.0, 0.25, 0.4), uThin);
          vec3 cool = mix(vec3(1.0, 0.2, 0.05), vec3(0.7, 0.2, 0.75), uThin);
          vec3 color = mix(hot, cool, smoothstep(0.0, 2.5, up)) * glow * uHeat;
          gl_FragColor = vec4(color, 1.0 - exp(-0.5 * color.r));
        }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    })
    // Three thin shells instead of a volume: far less work per pixel, for phones and tablets
    for (const wide of [0, 0.09, 0.2]) {
      const outline: THREE.Vector2[] = []
      for (let k = 0; k <= 12; k++) outline.push(new THREE.Vector2(((1.08 + wide) * k) / 12, -0.62 - wide + (0.62 + wide) * (k / 12) ** 2.4))
      for (let k = 1; k <= 18; k++) outline.push(new THREE.Vector2(1.08 + wide + (0.05 + wide * 0.35) * k * 0.5, k * 0.5))
      const shell = new THREE.Mesh(new THREE.LatheGeometry(outline, 40), this.hot)
      shell.scale.setScalar(r)
      shell.frustumCulled = false
      shell.renderOrder = 21
      this.glow.add(shell)
    }

    this.vapour = new THREE.ShaderMaterial({
      uniforms: { uNoise: { value: noise }, uTime: { value: 0 }, uPower: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec3 vN, vV;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalMatrix * normal;
          vV = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform float uTime, uPower;
        varying vec3 vN, vV;
        varying vec2 vUv;
        void main() {
          float n = texture2D(uNoise, vec2(vUv.x, vUv.y * 0.5 - uTime * 2.6)).r;
          float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.5);
          float a = edge * smoothstep(0.0, 0.06, vUv.y) * pow(max(1.0 - vUv.y, 0.0), 1.6) * smoothstep(0.25, 0.7, n + 0.25 * (1.0 - vUv.y)) * uPower;
          gl_FragColor = vec4(vec3(0.95, 0.97, 1.0), a);
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    })
    const cone = new THREE.CylinderGeometry(1, 0.12, 1, 16, 10, true).translate(0, 0.5, 0)
    this.trails = tips.map((tip) => {
      const trail = new THREE.Mesh(cone, this.vapour)
      trail.position.copy(tip)
      trail.scale.set(r * 0.42, r * 5, r * 0.42)
      trail.renderOrder = 12
      return trail
    })
    this.group.add(this.glow, ...this.trails)
  }

  /** heat, thin, burn and vapour 0 to 1. windX, windY: where the air blows, in the booster's own axes. */
  update(time: number, heat: number, thin: number, burn: number, vapour: number, windX: number, windY: number) {
    this.glow.visible = heat > 0.01
    const u = this.hot.uniforms
    u.uTime.value = this.vapour.uniforms.uTime.value = time % 100
    u.uHeat.value = heat
    u.uThin.value = thin
    u.uBurn.value = burn
    u.uLean.value = Math.max(-0.35, Math.min(0.35, windX / Math.max(windY, 0.3)))
    this.vapour.uniforms.uPower.value = vapour
    for (const trail of this.trails) {
      trail.visible = vapour > 0.01
      trail.rotation.z = Math.atan2(-windX, windY)
    }
  }
}

/** The air a returning Starship heats until it glows: a hot layer just off the belly that wraps around the sides and trails downwind. */
export class Plasma {
  readonly mesh: THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial>

  constructor(noise: THREE.Texture, radius: number) {
    const low = new THREE.Vector3(-34, -30, -11), high = new THREE.Vector3(9, 74, 11)
    const size = high.clone().sub(low), middle = high.clone().add(low).multiplyScalar(0.5)
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z).translate(middle.x, middle.y, middle.z), new THREE.ShaderMaterial({
      uniforms: {
        uHeat: { value: 0 }, uTime: { value: 0 }, uThin: { value: 0 }, uWind: { value: new THREE.Vector2(-1, 0) },
        uEye: { value: new THREE.Vector3() }, uLow: { value: low }, uHigh: { value: high }, uRadius: { value: radius }, uNoise: { value: noise },
      },
      vertexShader: /* glsl */ `
        varying vec3 vP;
        void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      // Steps along each line of sight and adds up the glow it passes through, stopping at the hull.
      fragmentShader: /* glsl */ `
        uniform float uHeat, uTime, uThin, uRadius;
        uniform vec2 uWind;
        uniform vec3 uEye, uLow, uHigh;
        uniform sampler2D uNoise;
        varying vec3 vP;
        const float STEPS = 20.0;
        float hull(float y) {
          if (y > 51.568) return sqrt(max(0.0, 1.0 - (y - 51.0) * (y - 51.0)));
          float k = clamp((y - 38.0) / 14.513, 0.0, 1.0);
          return uRadius * pow(1.0 - k * k, 0.82);
        }
        void main() {
          vec3 ray = normalize(vP - uEye) + 1e-6;
          // Measure from where the line of sight enters the box: the camera can be 40 km away, too far for exact numbers
          vec3 back = max((vP - uLow) / ray, (vP - uHigh) / ray);
          float eye = distance(vP, uEye);
          float to = min(min(back.x, min(back.y, back.z)), eye);
          vec3 start = vP - ray * to;
          float before = eye - to;
          // End at the hull where the line of sight meets it, so the steps stay short in front of the belly
          float qa = max(dot(ray.xz, ray.xz), 1e-5), qb = dot(start.xz, ray.xz), r = uRadius;
          for (int k = 0; k < 4; k++) {
            float root = qb * qb - qa * (dot(start.xz, start.xz) - r * r);
            if (root < 0.0) break;
            float hit = (-qb - sqrt(root)) / qa, y = start.y + ray.y * hit;
            if (hit < 0.0 || y < 0.0 || y > 52.0) break;
            if (k == 3) to = min(to, hit);
            r = hull(y);
          }
          float stride = to / STEPS;
          float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec3 glow = vec3(0.0);
          for (float i = 0.0; i < STEPS; i++) {
            float away = (i + jitter) * stride;
            vec3 p = start + ray * away;
            float across = length(p.xz);
            float off = across - hull(p.y);
            if (off < 0.0 && p.y > 0.0 && p.y < 52.0) break;

            float down = p.x / uWind.x;           // how far downwind of the ship's middle
            float root = p.y - uWind.y * down;    // where along the ship this air came past
            float body = smoothstep(-2.5, 1.5, root) * smoothstep(54.0, 49.0, root);
            float wave = 0.02 * sin(down * 0.35 - uTime * 7.0);
            float streak = textureLod(uNoise, vec2(root * 0.055, down * 0.012 - uTime * 0.9), 0.0).r;
            float strand = textureLod(uNoise, vec2(root * 0.16 + wave, down * 0.009 - uTime * 1.3), 0.0).r;
            float wisp = textureLod(uNoise, vec2(root * 0.017 + 0.3, down * 0.022 - uTime * 0.55), 0.0).g;

            // Shock layer in front of the belly, thickest where the air hits head-on
            float facing = p.x / max(across, 0.01);
            float ends = smoothstep(-1.5, 0.5, p.y) * smoothstep(53.5, 51.0, p.y);
            float sheet = (off - 0.75 - 0.35 * wisp) / 0.6;
            float front = exp(-sheet * sheet) * smoothstep(-0.25, 0.75, facing) * ends * (0.65 + 0.7 * streak);

            // Two glowing sheets that leave the sides and spread and fade downwind
            float width = 0.55 + 0.07 * max(down, 0.0);
            float side = (abs(p.z) - hull(root) - 0.45 - 0.03 * down - (wisp - 0.5) * 0.12 * max(down, 0.0)) / width;
            float trail = exp(-side * side) * body * smoothstep(3.0, 22.0, before + away) * smoothstep(-2.0, 2.5, down) * exp(-max(down, 0.0) / mix(6.0, 12.0, uHeat))
              * (0.12 + 1.5 * smoothstep(0.42, 0.72, 0.5 * strand + 0.3 * streak + 0.2 * wisp));

            // Orange-white at the belly, pink and violet where the air is thinner or has cooled
            vec3 hot = mix(vec3(1.0, 0.27, 0.05), vec3(1.0, 0.2, 0.36), uThin);
            vec3 cool = mix(vec3(1.0, 0.3, 0.16), vec3(0.75, 0.2, 0.85), clamp(uThin * 0.8 + down * 0.06, 0.0, 1.0));
            glow += (hot * front * 0.4 + vec3(0.5, 0.36, 0.24) * front * front * uHeat * 0.16 + cool * trail * 0.28) * stride;
          }
          glow *= uHeat;
          gl_FragColor = vec4(glow, 1.0 - exp(-0.55 * max(glow.r, glow.b))); // covers a little of what is behind, or bright clouds wash the colour out
        }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, transparent: true, depthWrite: false, depthTest: false, side: THREE.BackSide,
    }))
    this.mesh.renderOrder = 21
    this.mesh.visible = false
  }

  /** heat 0 to 1. windX, windY: where the air blows, in the ship's own axes. */
  update(time: number, heat: number, thin: number, windX: number, windY: number, camera: THREE.Camera) {
    this.mesh.visible = heat > 0.01
    const u = this.mesh.material.uniforms
    u.uTime.value = time % 100
    u.uHeat.value = heat
    u.uThin.value = thin
    u.uWind.value.set(Math.min(windX, -0.35), windY)
    if (this.mesh.visible) this.mesh.worldToLocal(u.uEye.value.copy(camera.position))
  }
}

/** Camera-facing smoke puffs, shaded as if they were round. Hot ones glow. */
export class Smoke {
  readonly mesh: THREE.Mesh
  private puffs: Puff[] = []
  private a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4)
  private b = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4)
  private geometry = new THREE.InstancedBufferGeometry()
  private material: THREE.ShaderMaterial

  constructor(noise: THREE.Texture) {
    const quad = new THREE.PlaneGeometry(2, 2)
    this.geometry.index = quad.index
    this.geometry.setAttribute('position', quad.getAttribute('position'))
    this.geometry.setAttribute('aPos', this.a)
    this.geometry.setAttribute('aLook', this.b)
    this.geometry.instanceCount = 0
    this.material = new THREE.ShaderMaterial({
      uniforms: { uNoise: { value: noise }, uSunV: { value: new THREE.Vector3() }, uCenter: { value: new THREE.Vector3() } },
      vertexShader: /* glsl */ `
        attribute vec4 aPos, aLook;
        uniform vec3 uCenter;
        varying vec2 vUv;
        varying vec4 vLook;
        varying float vHeight;
        void main() {
          vUv = position.xy;
          vLook = aLook;
          vec4 mv = viewMatrix * vec4(uCenter, 1.0) + vec4(mat3(viewMatrix) * aPos.xyz, 0.0);
          mv.xy += position.xy * aPos.w;
          vec3 up = vec3(viewMatrix[1][0], viewMatrix[1][1], 0.0);
          vHeight = (aPos.y + uCenter.y + dot(up.xy, position.xy) * aPos.w) / aPos.w;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform vec3 uSunV;
        varying vec2 vUv;
        varying vec4 vLook; // alpha, heat, shade, spin
        varying float vHeight;
        void main() {
          float r = length(vUv);
          if (r > 1.0) discard;
          float c = cos(vLook.w), s = sin(vLook.w);
          vec2 q = mat2(c, -s, s, c) * vUv;
          vec4 n = texture2D(uNoise, q * 0.19 + vLook.w * 0.37);
          float a = smoothstep(1.0, 0.25, r + (n.r - 0.5) * 0.9) * smoothstep(1.0, 0.6, r) * vLook.x * smoothstep(0.0, 0.4, vHeight);
          if (a < 0.004) discard; // too thin to see
          vec3 normal = normalize(vec3(vUv + (n.gb - 0.5) * 0.9, sqrt(max(0.0, 1.0 - r * r)) + 0.15));
          float light = 0.5 + 0.5 * dot(normal, uSunV);
          vec3 smoke = vLook.z * mix(vec3(0.34, 0.38, 0.46), vec3(1.05, 0.98, 0.88), light);
          vec3 fire = mix(vec3(2.4, 0.42, 0.05), vec3(9.0, 4.6, 1.5), smoothstep(0.5, 1.0, vLook.y * (0.6 + n.a * 0.8)));
          gl_FragColor = vec4(mix(smoke, fire, clamp(vLook.y * 1.4 * (0.4 + n.r), 0.0, 1.0)), a);
        }`,
      transparent: true, depthWrite: false,
    })
    this.mesh = new THREE.Mesh(this.geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 10
  }

  add(p: Partial<Puff> & { x: number; y: number }) {
    if (this.puffs.length >= MAX) this.puffs.shift()
    this.puffs.push({
      z: 0, vx: 0, vy: 0, vz: 0, size: 4, grow: 4, age: 0, life: 4, alpha: 0.5, heat: 0, shade: 0.9, spin: Math.random() * 6.28, ...p,
    })
  }

  clear() { this.puffs.length = 0 }

  /** moon: no air to slow the puffs down, and a weaker pull. */
  update(dt: number, camera: THREE.Camera, sun: THREE.Vector3, moon: boolean) {
    this.puffs = this.puffs.filter((p) => (p.age += dt) < p.life)
    const center = this.material.uniforms.uCenter.value as THREE.Vector3
    center.copy(camera.position)
    this.material.uniforms.uSunV.value.copy(sun).transformDirection(camera.matrixWorldInverse)
    const slow = Math.exp(-dt * 0.9)
    this.puffs.forEach((p, i) => {
      if (moon) p.vy -= 1.62 * dt
      else if (p.y < 30_000) { p.vx *= slow; p.vy *= slow; p.vz *= slow }
      else p.vy -= 9.81 * dt // no air up there: they fall along with the rocket
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt
      p.size += p.grow * dt
      p.y = Math.max(p.y, p.size * 0.35)
      const t = p.age / p.life
      this.a.setXYZW(i, p.x - center.x, p.y - center.y, p.z - center.z, p.size)
      this.b.setXYZW(i, p.alpha * Math.min(1, t * 12) * (1 - t) ** 1.3, p.heat * Math.max(0, 1 - t * 2.2), p.shade, p.spin + p.age * 0.15)
    })
    this.a.needsUpdate = this.b.needsUpdate = true
    this.geometry.instanceCount = this.puffs.length
  }
}

export class Debris {
  readonly mesh: THREE.InstancedMesh
  private bits: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; size: THREE.Vector3 }[] = []

  constructor() {
    this.mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.6, metalness: 0.6 }), 90)
    this.mesh.count = 0
    this.mesh.frustumCulled = false
    this.mesh.castShadow = true
  }

  clear() { this.bits = []; this.mesh.count = 0 }

  burst(x: number, y: number, length: number, vx: number, vy: number) {
    const random = (k: number) => (Math.random() - 0.5) * k
    this.bits = Array.from({ length: 90 }, () => ({
      p: new THREE.Vector3(x + random(length * 0.2), y + Math.random() * length * 0.6, random(length * 0.2)),
      v: new THREE.Vector3(vx * 0.3 + random(90), Math.max(vy * 0.2, -30) + 15 + Math.random() * 60, random(90)),
      r: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0),
      size: new THREE.Vector3(0.3 + Math.random() * length * 0.06, 0.15 + Math.random() * 0.5, 0.3 + Math.random() * length * 0.04),
    }))
    this.mesh.count = this.bits.length
  }

  update(dt: number) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion()
    this.bits.forEach((b, i) => {
      if (b.p.y > 0.3) {
        b.v.y -= 9.81 * dt
        b.r.x += dt * 5
        b.r.y += dt * 3
        b.p.addScaledVector(b.v, dt)
        b.p.y = Math.max(b.p.y, 0.2)
      }
      this.mesh.setMatrixAt(i, m.compose(b.p, q.setFromEuler(b.r), b.size))
    })
    if (this.bits.length) this.mesh.instanceMatrix.needsUpdate = true
  }
}

/** A comet: bright at the head on the left, fading along its tail. */
const comet = (hot: number, cool: number) => new THREE.ShaderMaterial({
  uniforms: { uGain: { value: 0 }, uHot: { value: new THREE.Color(hot) }, uCool: { value: new THREE.Color(cool) } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */ `
    uniform float uGain;
    uniform vec3 uHot, uCool;
    varying vec2 vUv;
    void main() {
      float across = abs(vUv.y - 0.5) * 2.0 / max(0.05, sqrt(min(1.0, vUv.x * 9.0))); // a round head
      float tail = pow(max(0.0, 1.0 - vUv.x), 1.8) * smoothstep(0.0, 0.05, vUv.x);
      float glow = tail * exp(-across * across * (6.0 + 22.0 * vUv.x)) * max(0.0, 1.0 - across);
      float cover = min(1.0, glow * uGain); // covers what is behind it, or it would pale against the clouds
      gl_FragColor = vec4(mix(uCool, uHot, smoothstep(0.35, 0.9, glow)) * cover * (1.0 + uGain * glow * 0.5), cover);
    }`,
  transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide,
})
const cometShape = new THREE.PlaneGeometry(1, 1).translate(0.45, 0, 0)
// Where a satellite goes once it has left the ship's side: into the chase camera's picture, below the horizon or above it. Seen from the ship, the horizon is 16.5 degrees down.
const FALL = new THREE.Vector3(-0.2, -0.46, -0.86), LEAVE = new THREE.Vector3(-0.3, -0.2, -0.93)
const BURN = 9 // seconds after it is free, the air starts to burn it

interface Sent {
  group: THREE.Object3D
  wings: THREE.Object3D[]
  fate: 'orbit' | 'lost' | 'earth' | 'space'
  out: number // metres it has slid out of the door
  age: number // seconds since it is free
  x: number
  y: number
  vx: number
  vy: number
  comets: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] // the burning satellite and two pieces of it, or its small engine
}

/** Satellites on their way out of the ship, and Dragon's trunk. Positions are relative to the ship, which moves at 7.7 km/s. */
export class Satellites {
  readonly group = new THREE.Group()
  private list: Sent[] = []
  private last: State | null = null
  private basis = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]

  reset(s: State) {
    for (const { comets } of this.list) for (const c of comets) c.material.dispose()
    this.group.clear()
    this.list = []
    this.last = { ...s }
  }

  update(s: State, dt: number, camera: THREE.Camera, trunk?: THREE.Object3D) {
    const was = this.last!
    if (s.sats < was.sats) {
      const fate = s.lost > was.lost ? 'lost' : s.burned > was.burned ? 'earth' : s.gone > was.gone ? 'space' : 'orbit'
      const { group, wings } = buildSatellite()
      this.send({ group, wings, fate, comets: [], out: 0, age: 0, x: 0, y: 0, vx: 0, vy: 0 })
    }
    if (trunk && was.trunk && !s.trunk && s.phase === 'retro') {
      const group = trunk.clone(), sin = Math.sin(s.tilt), cos = Math.cos(s.tilt)
      trunk.matrixWorld.decompose(group.position, group.quaternion, group.scale)
      group.visible = true
      this.send({ group, wings: [], fate: 'earth', comets: [], out: 0, age: 0.001, x: group.position.x - s.x, y: group.position.y - s.y, vx: -1.8 * sin, vy: -1.8 * cos })
    }
    const gained = s.vx - was.vx // the ship brakes, they fly on
    this.last = { ...s }
    this.group.visible = inOrbit(s) || s.phase === 'retro'
    this.group.position.set(s.x, s.y, 0)
    const sin = Math.sin(s.tilt), cos = Math.cos(s.tilt), up = SLOT.y - VEHICLES.ship.ref
    for (const a of this.list) {
      const lost = a.fate === 'lost'
      if (a.age === 0) { // still guided by the ship
        a.out += 4 * dt // fast enough to be clear of the nose when the ship turns around
        a.x = -a.out * cos + up * sin
        a.y = a.out * sin + up * cos
        a.group.rotation.z = -s.tilt
        if (a.out < (lost ? 3.2 : 6.3)) { a.group.position.set(a.x, a.y, 0); continue }
        const push = lost ? 2.2 : 4, along = lost ? 0.9 : 0.45 // a little toward the nose: they pass over the ship when it brakes
        a.vx = -push * cos + along * sin
        a.vy = push * sin + along * cos
      }
      a.age += dt
      a.vx -= gained
      a.x += a.vx * dt
      a.y += a.vy * dt
      a.group.position.set(a.x, a.y, 0)
      if (lost) { a.group.rotation.z += dt * 0.9; a.group.rotation.x += dt * 0.6 }
      else if (a.fate !== 'earth') for (const [i, wing] of a.wings.entries()) wing.scale.z = (i ? -1 : 1) * Math.max(0.001, THREE.MathUtils.smoothstep(a.age, 2, 7))
      if (a.fate === 'earth') this.fall(a, dt, camera)
      else if (a.fate === 'space') this.leave(a, camera)
    }
  }

  private send(a: Sent) {
    if (a.fate === 'earth' || a.fate === 'space') a.comets = Array.from({ length: a.fate === 'earth' ? 3 : 1 }, () => {
      const c = new THREE.Mesh(cometShape, a.fate === 'earth' ? comet(0xfff0d0, 0xff4a08) : comet(0xe6f4ff, 0x4aa8ff))
      c.matrixAutoUpdate = c.frustumCulled = c.visible = false
      return c
    })
    this.group.add(a.group, ...a.comets)
    this.list.push(a)
  }

  private fall(a: Sent, dt: number, camera: THREE.Camera) {
    const { smoothstep } = THREE.MathUtils
    a.group.position.addScaledVector(FALL, 1.1 * a.age ** 3)
    a.group.rotation.x += dt * 0.25
    a.group.rotation.z += dt * 0.15
    const heat = a.age - BURN
    a.group.position.x -= 0.3 * a.group.position.length() * smoothstep(heat, 0, 10) // the air holds it back
    const far = a.group.position.distanceTo(camera.position.clone().sub(this.group.position))
    a.group.visible = heat < 5
    a.comets.forEach((c, i) => { // it breaks up in the middle of the burn, and the pieces go out one after the other
      const apart = i && Math.max(0, heat - 3) * 0.006 * far
      const gain = smoothstep(heat, i ? 3 : 0, i ? 4 : 3) * (1 - smoothstep(heat, 7 - i, 10 - i)) * (i ? 1.6 : 3) * (0.85 + 0.15 * Math.sin(a.age * 31 + i * 2))
      const at = a.group.position.clone().add(new THREE.Vector3(-apart * i, apart * (i === 1 ? 0.35 : -0.35), 0))
      this.draw(c, at, camera, far * (i ? 0.13 : 0.26) * smoothstep(heat, 0, 4), far * (i ? 0.012 : 0.026), gain)
    })
  }

  private leave(a: Sent, camera: THREE.Camera) {
    const { smoothstep } = THREE.MathUtils
    a.group.position.addScaledVector(LEAVE, 0.6 * a.age ** 3)
    const far = a.group.position.distanceTo(camera.position.clone().sub(this.group.position))
    a.group.visible = far < 20_000
    const size = far * (1 - 0.75 * smoothstep(a.age, 6, 26))
    this.draw(a.comets[0], a.group.position, camera, size * 0.05, size * 0.014, 4 * smoothstep(a.age, 3, 7) * (1 - smoothstep(a.age, 16, 30)))
  }

  /** Lays a comet's tail to the west, where the satellite came from, with its flat side to the camera. */
  private draw(c: Sent['comets'][number], at: THREE.Vector3, camera: THREE.Camera, long: number, wide: number, gain: number) {
    c.visible = gain > 0.01
    if (!c.visible) return
    c.material.uniforms.uGain.value = gain
    const [x, y, z] = this.basis
    z.copy(camera.position).sub(this.group.position).sub(at).normalize()
    y.crossVectors(z, x.set(-1, 0.12, 0).normalize()).normalize()
    z.crossVectors(x, y)
    c.matrix.makeBasis(x.multiplyScalar(long), y.multiplyScalar(wide), z).setPosition(at)
  }
}
