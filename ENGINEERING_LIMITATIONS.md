# Limits

Use HoloCAD for ideas, layouts and prototypes. Have a qualified person check anything that carries load, pressure, mains voltage, people or patients.

## Shapes

- Parts are **triangle meshes**, not exact curves. Circles are many-sided. This is fine for 3D printing, not for precision machining.
- Joining, cutting and overlap use the Manifold library and give closed solids.
- Rounding works on box edges only. There is no STEP file support.
- Bolts have no real threads. Gears use an involute outline without a strength check. Springs have no stiffness.
- Snapping and alignment use each part's bounding box.
- Constraints are lock, group, attach, parent and joined ports. There is no full constraint solver.
- Mass is volume times a typical density.

## Buildings

- No structural, fire, stair or building-code check.
- The floor above stairs has no opening. Area is measured inside the walls.

## Electronics

- Checks cover the known mistakes in the [guide](ELECTRONICS_GUIDE.md), nothing more.
- Simulation is steady state only, and leaves out sensors, motors, displays and chips.
- Wires choose their own path. You cannot place bends by hand. They are hidden in the exploded view.
- The KiCad netlist has not been opened in KiCad.

## Templates

- REDSENSE is a research layout. It makes no medical claim and has no clinical validation.
- NEUTRIX shows equipment and pipes. It says nothing about flow, pressure or treatment results.

## Hands and voice

- Hand tracking was tested with simulated hands only. Real comfort, accuracy and tracking speed are unknown.
- Depth from one webcam is rough, so push and pull is less exact than sideways movement.
- Voice was tested with five computer-spoken English sentences, not with people or background noise.

## Speed

On a laptop with AMD Radeon 740M graphics at 1440 x 860, 300 parts with 534,000 triangles took about 13 ms per picture without glow (enough for 60 per second) and 27 ms with glow (about 37). Automatic quality turns glow off when drawing is slow. These are drawing times from a test script, not a long session with the camera running.

## Not included

A connection to an outside AI service. The assistant answers from the built-in facts and fixed rules only.
