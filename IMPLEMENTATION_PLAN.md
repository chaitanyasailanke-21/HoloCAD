# Implementation plan

| Phase | Content | State |
| --- | --- | --- |
| 1 | Audit and design | Done |
| 2 | Project format, operations, undo | Done |
| 3 | 95 parts and component facts | Done |
| 4 | Circuits: schematic, rules, ngspice | Done |
| 5 | 3D view, display modes, CAD tools | Done |
| 6 | Panels, two-hand gestures, palm menu | Done, simulated hands only |
| 7 | Offline voice, commands, assistant | Done, recorded speech only |
| 8 | Templates, saving, exports, floor plan | Done |
| 9 | Browser checks and speed | Done |
| 10 | Guides | Done |

## Next, in this order

1. **Try it with real hands,** using the five minute test in the [hand guide](HAND_GESTURE_GUIDE.md), and tune [config.ts](src/config.ts) from the results. Nothing else matters as much.
2. Check your own REDSENSE and NEUTRIX dimensions against the templates.
3. Open an exported netlist in KiCad.
4. Later ideas: wire bends by hand, stair openings, STEP export, simulation over time.
