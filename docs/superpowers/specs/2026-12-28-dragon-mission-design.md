# Dragon missions: design

**Why:** a real SpaceX flight for Falcon 9 to fly from start to finish, like the Moon mission is for Starship.

**Approved in chat** on 2026-12-28.

## What the player flies

Falcon 9 gets a mission choice: **Booster**, **Crew Dragon**, **Cargo Dragon** and **Escape test**. Crew and Cargo are made of legs like the other missions: play all, start at one, or play one only, in Assisted or Manual, with the autopilot, by keyboard or touch.

| Leg | Goal | Fails when |
|---|---|---|
| Ascent | as today, with Dragon on top. The player stays with Dragon after separation | as today |
| Climb to orbit | fly the upper stage to orbital speed | wrong height, out of fuel |
| Docking | nose cap opens, ease nose first into the station's port | too fast at contact, or drifts away |
| Deorbit burn | drop the trunk, turn to the marker, brake with the nose thrusters | out of fuel |
| Re-entry | heat shield forward, lean to move the landing point | turned too far: burns up |
| Splashdown | small parachutes near 5.5 km, the four main ones near 1.8 km | opened too fast: torn. Too late: hits the water hard |

Skipped time gets a caption: later that day, months at the station, half an orbit.

- **Score:** landing accuracy, parachute timing, splashdown speed, plus docking speed and deorbit burn if flown.
- **Crew only: escape.** E, or a button on touch screens, fires the capsule off Falcon 9 any time before the stages part. It lands under its parachutes.
- **Escape test:** the rocket fails at a random moment on the way up, and breaks up 4 seconds later. Scored on reaction time, landing at sea and splashdown speed. Normal launches never fail at random.

## Look

Crew: windows, four escape-engine pods, trunk with four fins. Cargo: no windows or pods, two fins. Trunk: solar cells on one half, white on the other. Station: modules, docking port, solar wings. Both capsules in the rocket viewer.

## Approaches

- **Linked phases in a flight model of their own, sharing the Moon mission's docking (chosen):** always something to fly, and the old missions keep their physics.
- **Teach the booster's flight model about capsules:** fewer files, but every rule there would need a Dragon exception.
- **One continuous simulation:** hours of coasting.

## Not included

Walking around the station, the recovery ship, flying the booster home in the same mission, undocking by hand.

## Constraints

No new dependencies, models, textures or sound files. The existing missions must fly exactly as before.
