// Exhaust, smoke, fire and debris.
import * as THREE from 'three'
import { SUN } from './sky.ts'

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

/** White gas from the small thrusters that turn the rocket. Attach to the hull. */
export class Jets {
  readonly group = new THREE.Group()
  private sides: { turns: number; material: THREE.ShaderMaterial }[] = []
  private push = 0 // smoothed, so only one side shows at a time

  /** rows: height of each thruster row, and 1 if it sits above the centre of mass or -1 below. */
  constructor(noise: THREE.Texture, radius: number, length: number, rows: [y: number, end: number][]) {
    const cone = new THREE.CylinderGeometry(1, 0.1, 1, 24, 12, true).translate(0, 0.5, 0).rotateZ(-Math.PI / 2)
    for (const turns of [1, -1]) {
      const material = new THREE.ShaderMaterial({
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
            float n = texture2D(uNoise, vec2(vUv.x, vUv.y * 0.6 - uTime * 3.0)).r;
            float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
            float a = edge * pow(max(1.0 - vUv.y, 0.0), 1.4) * (0.5 + n) * uPower;
            gl_FragColor = vec4(vec3(0.95, 0.98, 1.05), min(a, 0.95));
          }`,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      })
      this.sides.push({ turns, material })
      for (const [y, end] of rows) for (const splay of [-0.4, 0.4]) {
        const angle = (turns * end > 0 ? Math.PI : 0) + splay // gas leaves on the side the hull is pushed away from
        const jet = new THREE.Mesh(cone, material)
        jet.position.set(Math.cos(angle) * radius, y, -Math.sin(angle) * radius)
        jet.rotation.y = angle
        jet.scale.set(length, length * 0.22, length * 0.22)
        jet.renderOrder = 12
        this.group.add(jet)
      }
    }
  }

  update(time: number, dt: number, firing: number) {
    this.push += ((Math.abs(firing) > 0.06 ? Math.sign(firing) * 0.4 + firing * 0.6 : 0) - this.push) * (1 - Math.exp(-dt / 0.1))
    for (const { turns, material } of this.sides) {
      material.uniforms.uPower.value = Math.max(0, this.push * turns)
      material.uniforms.uTime.value = time % 100
    }
    this.group.visible = Math.abs(this.push) > 0.01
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
  private glow: THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial>
  private vapour: THREE.ShaderMaterial
  private trails: THREE.Mesh[]

  constructor(noise: THREE.Texture, r: number, tips: THREE.Vector3[]) {
    const low = new THREE.Vector3(-3.2, -1.8, -3.2).multiplyScalar(r), high = new THREE.Vector3(3.2, 11, 3.2).multiplyScalar(r)
    const size = high.clone().sub(low), middle = high.clone().add(low).multiplyScalar(0.5)
    this.glow = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z).translate(middle.x, middle.y, middle.z), new THREE.ShaderMaterial({
      uniforms: {
        uHeat: { value: 0 }, uTime: { value: 0 }, uThin: { value: 0 }, uBurn: { value: 0 }, uLean: { value: 0 },
        uEye: { value: new THREE.Vector3() }, uLow: { value: low }, uHigh: { value: high }, uRadius: { value: r }, uNoise: { value: noise },
      },
      vertexShader: /* glsl */ `
        varying vec3 vP;
        void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      // Adds up the glow along each line of sight, like the ship's plasma. Lengths are in hull radii.
      fragmentShader: /* glsl */ `
        uniform float uHeat, uTime, uThin, uBurn, uLean, uRadius;
        uniform vec3 uEye, uLow, uHigh;
        uniform sampler2D uNoise;
        varying vec3 vP;
        const float STEPS = 28.0;
        void main() {
          vec3 ray = normalize(vP - uEye) + 1e-6;
          vec3 back = max((vP - uLow) / ray, (vP - uHigh) / ray);
          float to = min(min(back.x, min(back.y, back.z)), distance(vP, uEye));
          vec3 start = vP - ray * to;
          // Stop at the hull
          float qa = max(dot(ray.xz, ray.xz), 1e-5), qb = dot(start.xz, ray.xz);
          float root = qb * qb - qa * (dot(start.xz, start.xz) - uRadius * uRadius);
          if (root > 0.0) {
            float hit = (-qb - sqrt(root)) / qa;
            if (hit > 0.0 && start.y + ray.y * hit > 0.0) to = min(to, hit);
          }
          float stride = to / STEPS;
          float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec3 glow = vec3(0.0);
          for (float i = 0.0; i < STEPS; i++) {
            vec3 p = (start + ray * (i + jitter) * stride) / uRadius;
            float up = max(p.y, 0.0);
            p.x -= uLean * up * 0.8; // the wind bends it to one side
            float across = length(p.xz);
            float turn = atan(p.z, p.x) / 6.2831853;
            float streak = textureLod(uNoise, vec2(turn * 5.0, up * 0.05 - uTime * 1.5), 0.0).r;
            float wisp = textureLod(uNoise, vec2(turn * 2.0 + 0.4, up * 0.11 - uTime * 0.9), 0.0).g;

            // Bowl-shaped shock standing off the engines. The landing burn pushes it away.
            float bowl = (p.y + 0.62 - 0.42 * across * across + 0.1 * wisp) / 0.2;
            float shock = exp(-bowl * bowl) * smoothstep(1.55, 0.9, across) * (0.7 + 0.6 * wisp) * (1.0 - 0.9 * uBurn);

            // Hot air that wraps the hull, widens and breaks up into streaks
            float width = 0.1 + 0.045 * up;
            float sheet = (across - 1.08 - 0.05 * up - (wisp - 0.5) * 0.09 * up) / width;
            float torn = mix(1.0, 2.4 * smoothstep(0.38, 0.75, 0.65 * streak + 0.35 * wisp), smoothstep(0.0, 2.5, up));
            float sheath = exp(-sheet * sheet) * smoothstep(-0.35, 0.1, p.y) * exp(-up / mix(1.6, 3.4, uHeat)) * smoothstep(10.5, 7.0, up) * torn;

            vec3 hot = mix(vec3(1.0, 0.36, 0.09), vec3(1.0, 0.25, 0.4), uThin);
            vec3 cool = mix(vec3(1.0, 0.2, 0.05), vec3(0.7, 0.2, 0.75), uThin);
            glow += (hot * shock * 1.5 + mix(hot, cool, smoothstep(0.0, 2.5, up)) * sheath) * stride / uRadius;
          }
          glow *= 1.5 * uHeat;
          gl_FragColor = vec4(glow, 1.0 - exp(-0.5 * glow.r));
        }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, transparent: true, depthWrite: false, depthTest: false, side: THREE.BackSide,
    }))
    this.glow.renderOrder = 21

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
  update(time: number, heat: number, thin: number, burn: number, vapour: number, windX: number, windY: number, camera: THREE.Camera) {
    this.glow.visible = heat > 0.01
    const u = this.glow.material.uniforms
    u.uTime.value = this.vapour.uniforms.uTime.value = time % 100
    u.uHeat.value = heat
    u.uThin.value = thin
    u.uBurn.value = burn
    u.uLean.value = Math.max(-0.35, Math.min(0.35, windX / Math.max(windY, 0.3)))
    if (this.glow.visible) this.glow.worldToLocal(u.uEye.value.copy(camera.position))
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
        const float STEPS = 36.0;
        float hull(float y) {
          float k = clamp((y - 38.0) / 14.0, 0.0, 1.0);
          return uRadius * pow(1.0 - k * k, 0.62);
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
          float a = smoothstep(1.0, 0.25, r + (n.r - 0.5) * 0.9) * vLook.x * smoothstep(0.0, 0.4, vHeight);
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

  update(dt: number, camera: THREE.Camera) {
    this.puffs = this.puffs.filter((p) => (p.age += dt) < p.life)
    const center = this.material.uniforms.uCenter.value as THREE.Vector3
    center.copy(camera.position)
    this.material.uniforms.uSunV.value.copy(SUN).transformDirection(camera.matrixWorldInverse)
    const slow = Math.exp(-dt * 0.9)
    this.puffs.forEach((p, i) => {
      p.vx *= slow; p.vy *= slow; p.vz *= slow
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
