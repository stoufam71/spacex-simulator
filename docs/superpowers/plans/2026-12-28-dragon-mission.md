# Dragon Missions Implementation Plan

**Goal:** Crew Dragon and Cargo Dragon missions for Falcon 9 in six linked legs, and an escape test.

**Architecture:** `src/dragon.ts` owns every phase flown as the capsule; `step()` hands over to it when `s.id === 'dragon'`. The climb reuses the existing model with a new `upper` vehicle. Docking is shared with the Moon mission through `closeIn()` in `src/moon.ts`.

**Tech stack:** TypeScript, Three.js, Vite, `node --test`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-28-dragon-mission-design.md`

## Shared names

- `VehicleId` gains `'upper' | 'dragon'`. `Part` gains `'crew' | 'cargo' | 'escape'`.
- `Leg` gains `'docking' | 'retro' | 'reentry' | 'splashdown'`; `Phase` gains those and `'escape'`.
- `State` gains `trunk, chutes, chuteAge, drogueAt, mainsAt, failAt, broken, escaped, reaction`. `Input` gains `escape?`.
- `src/dragon.ts`: `approach(s)`, `canEscape(s)`, `escape(s)`, `stepDragon(s, input, dt)`, `guideDragon(s, g)`, `flyDragon(s, g)`.

## Review focus

1. Holding any one key, or none, from re-entry on ends with a clear reason. Docking and the deorbit burn just wait.
2. Space pressed twice quickly at the parachutes does not tear the main ones.
3. An escape works on the pad, near the ground, at top speed and just before separation, and never for Cargo.
4. Escaping during a normal Crew launch, or in a one-phase flight, still ends in a splashdown and a score.
5. The old missions behave the same: their tests pass unchanged.

## Tasks

### 1. Flight model
- [ ] `test/dragon.test.ts`: whole mission and each leg alone, Assisted and Manual, Crew and Cargo; review focus 1 to 4
- [ ] `vehicles.ts`, `sim.ts`, `moon.ts`, `dragon.ts`, `guidance.ts`

### 2. Models and scenery
- [ ] Capsule, trunk, parachutes, Falcon 9 with Dragon, upper stage, station; plume, heat glow, splash, camera
- [ ] Check each by screenshot against photos

### 3. Display and menu
- [ ] Mission choice, leg names, target box, captions, escape key and button, viewer entries, README
- [ ] Every leg by autopilot in the browser, desktop and upright phone, no console errors
