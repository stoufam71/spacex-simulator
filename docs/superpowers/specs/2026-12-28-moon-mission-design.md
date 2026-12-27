# Moon mission: design

**Why:** the next step after the launch, satellite and return missions: fly Starship HLS from the pad to the surface of the Moon, as close to the real thing as the rockets already are.

## What the player flies

A fourth Starship mission, "Moon", made of legs like the others. A flight can start at any leg, or be one leg only, in Assisted or Manual, and the autopilot can fly all of it.

| Leg | Goal | Fails when |
|---|---|---|
| Ascent | as today, with HLS on top | as today |
| Climb to orbit | as today | as today |
| Refuelling | A/D/W/S push the ship sideways and up or down. Touch the depot's port gently | too fast at contact, or drifts away |
| Moon burn | burn forward until the path meets the Moon, then cut | out of fuel |
| Lunar orbit burn | brake until the low point of the orbit is near 15 km, then cut | flies past, hits the Moon, out of fuel |
| Braking burn | from 15 km up at 1.7 km/s, follow the tilt marker | hits the Moon |
| Moon landing | tip upright, the small upper engines take over near the ground, touch down on the legs | too fast, drifting, tilted or far from the site |

Empty time between legs is skipped with a caption: half an orbit, three days.

- **Assisted:** stops the drift near the depot, holds the attitude, sets the throttle while braking, and comes down by itself above the ground.
- **Manual:** none of that.
- **Score:** touchdown speed, tilt, distance from the site, fuel left, plus docking speed and the accuracy of both burns if they were flown.

## Look

- HLS: white, no tiles or flaps, legs, a band of solar panels, small landing engines high on the hull. Also in the rocket viewer.
- Fuel depot in Earth orbit.
- Moon: curved, grey and cratered, black sky with stars and the Earth, low sun with long shadows. Dust flies out flat and falls without billowing.

## Approaches

- **Linked phases (chosen):** each leg has its own simple physics, and coasting is skipped. Always something to fly.
- **One continuous Earth to Moon simulation:** more realistic, but it becomes an orbit planning game with long waits.

## Not included

Tanker flights (one docking stands in for them), Orion, crew, the elevator, the flight home, and terrain with height differences at the landing site.

## Constraints

No new dependencies, models, textures or sound files: everything is made in code. The existing missions must fly exactly as before.
