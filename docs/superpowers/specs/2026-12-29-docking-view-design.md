# Docking view: design

**Why:** docking should feel like flying the real capsule, not like watching it from outside.

**Look:** `dragon-docking-view.figcraft` (two landscape screens, two phone screens).

## What it does
- A sixth camera, **Docking view**, on `C` or the camera button. It is only offered during the docking phase, for Crew and Cargo Dragon. The game never picks it by itself.
- It looks straight out of Dragon's nose, with no hull in the picture, at 50 degrees (60 on upright screens).
- A fixed crosshair marks the middle of the picture: white, and green within the port's 0.8 m limit. Green means "you can dock now", not "dead centre".
- A cross-shaped target on the station's port shows in this view only.
- On upright phones, the distance line gets a dark strip behind it, in this view only.
- The view holds on the port once docked. When the docking phase ends, it becomes Onboard.

## Approaches
1. **Docking screen (chosen):** straight out of the nose with a crosshair, like SpaceX's docking simulator. The clearest for lining up.
2. Cockpit with seats, screens and windows: more atmosphere, but a big modelling job, and the port is harder to see.

## Not included
Kids' rides, the Starship tanker docking, sideways flight, and any change to controls, scoring or the autopilot.
