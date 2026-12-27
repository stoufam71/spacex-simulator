# Moon Mission Implementation Plan

**Goal:** a Starship HLS mission from the pad to the surface of the Moon, in seven linked legs.

**Architecture:** the new legs get their own flight model in `src/moon.ts`, which `step()` in `src/sim.ts` hands over to, because the existing one assumes air, Earth's gravity and a tower. They share the same `State`, so the pilot, the display, scoring and the view keep working. The view swaps the sky shader and the site when the ship is at the Moon.

**Tech stack:** TypeScript, Three.js, Vite, `node --test`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-28-moon-mission-design.md`

## Shared names

- `VehicleId` gains `'hls'`. `Part` gains `'moon'`. `Leg` and `Phase` gain `'refuel' | 'tli' | 'capture' | 'braking' | 'touchdown'`.
- `LEGS.moon = ['ascent', 'climb', 'refuel', 'tli', 'capture', 'braking', 'touchdown']`
- `src/moon.ts`: `stepMoon(s, input, dt)`, `guideMoon(s, g)`, `onDepot(assisted)`, `atMoon(s)`.

## Review focus

1. Holding one key, or none, through any new leg ends in a result with a clear reason. The exceptions are refuelling and the Moon burn: with no key pressed the ship just waits there, as in orbit.
2. Burning too long is fixed by turning round and burning back.
3. Bumping the depot off centre pushes the ship away instead of passing through it.
4. Engines switched off and on again during braking still allow a landing.
5. The old missions behave the same: their tests pass unchanged.

## Tasks

### 1. Moon landing: braking and touchdown
- [ ] Tests: pilot lands in Assisted and Manual; only a gentle, upright, centred touchdown counts; engines off is a crash; Assisted comes to rest sideways with no keys held
- [ ] `moon.ts`, `VEHICLES.hls`, guidance, scoring

### 2. Burns: Moon burn and lunar orbit burn
- [ ] Tests: pilot flies both; a poor cut stays in the leg and a second burn corrects it; never braking flies past the Moon; braking too long hits it
- [ ] Physics, guidance, scoring, skipped time

### 3. Refuelling
- [ ] Tests: pilot docks in both modes; too fast is a crash; off centre is pushed back; drifting away fails
- [ ] Physics, guidance, scoring

### 4. Link to the launch
- [ ] Tests: liftoff to touchdown in both modes, in order; every leg alone gives a score above 50; short flights are shorter
- [ ] `climbOn` and `progress` hand over to the Moon legs

### 5. Models and scenery
- [ ] HLS (viewer and stack), depot, Moon sky and site, dust, small engines, camera
- [ ] Check each by screenshot

### 6. Display and menu
- [ ] Mission button, leg names, target box per leg, clock with days, captions, viewer entry, README
- [ ] Play each leg in the browser with the autopilot, on a desktop and an upright phone size, with no console errors
