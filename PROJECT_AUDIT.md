# Project audit

State of the project before the expansion, what was done, and where it stands on 29 December 2026.

## Before

| Finding | State | Decision |
| --- | --- | --- |
| Camera, MediaPipe worker, smoothing, left/right identity | Worked in simulated tests | Kept |
| Calibration, pinch state machine | Worked in simulated tests | Kept |
| Drag tool, frame loop | Worked | Kept, extended |
| Scene held a single cube in its own store | Too limited | Replaced by the Project store; undo behaviour kept |
| Toolbar and status bar | Worked for one cube | Replaced by the new bars and panels |
| Parts, electronics, buildings, voice, saving, exports | Missing | Added |

## Faults found and fixed in the final check

- The speech model failed to load in the app.
- The house could not be exported to STL: walls with several windows were not closed solids.
- Closing a pinch pulled the cursor about 67 pixels in simulation, enough to miss a button. It now stays still.
- Two open hands started box selection and blocked two-hand resizing.
- The palm menu opened over a part just released.
- Simulation started by voice did not show in Checks. New panels opened on top of each other.

## Now

**Works, checked in the browser:** three workspaces, five templates, mouse select, drag, undo, wall drawing, menus, typed commands, schematic, checks, ngspice simulation, saving and reopening, GLB, glTF, OBJ, PLY and STL files reopened, offline speech from recorded sentences.

**Works with simulated hands:** grab, snap, release, losing a hand, two-hand resize and turn, box select, palm menu, delete zone, pressing list rows, moving, resizing, turning and docking panels.

**Needs you:** everything about real hands and a real camera and microphone.

**Partial:** constraints, rounding, wire paths, simulation. See [limits](ENGINEERING_LIMITATIONS.md).
