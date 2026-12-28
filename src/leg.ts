// How the Moon lander's legs move. Metres above the hull's foot, x outward from its middle.
import * as THREE from 'three'
import { deg, VEHICLES } from './vehicles.ts'

// The legs work like Falcon's: a plate hinged at the hull's foot carries the toe, and a shock strut runs from it to a pivot high on the hull.
// Two braces hold the strut's knee. Their other ends slide down rails as the strut pushes the leg out, and lock there. Only the strut changes length.
export const LEG = {
  down: VEHICLES.hls.target.y, // the toes stand this far below the hull
  hinge: new THREE.Vector3(4.9, 0.35, 0), top: new THREE.Vector3(4.67, 6.5, 0), // the plate's hinge and the strut's upper pivot
  open: -31.5 * deg, long: 2.87, // the plate's slope when it stands, and its length
  pin: new THREE.Vector3(1.4, 0.23, 0), // where the strut is pinned: along the plate and above it
  knee: 1.5, brace: 1.64, // from that pin up the strut to the knee, and from the knee to a rail
  rail: new THREE.Vector3(4.53, 0, 0.8),
}

/** Where a leg's parts are, from folded (0) to standing (1), in the leg's own plane. */
export function legPose(open: number) {
  const swing = Math.PI / 2 + open * (LEG.open - Math.PI / 2)
  const pin = LEG.pin.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), swing).add(LEG.hinge)
  const long = pin.distanceTo(LEG.top), knee = pin.clone().lerp(LEG.top, LEG.knee / long)
  const way = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), LEG.top.clone().sub(pin).normalize()) // up the strut
  return { swing, pin, knee, long, way, slider: knee.y - Math.sqrt(LEG.brace ** 2 - (knee.x - LEG.rail.x) ** 2 - LEG.rail.z ** 2) }
}
