# User guide

## The screen

- **Top:** project name (click it for projects and templates), Save, Export, the three workspaces, Hands (camera), Panels, Full view, Settings.
- **Left:** Library and Outline. **Right:** Properties and Assistant.
- **Bottom:** undo and redo, tools, handles, drag mode, snap, units, the command line and the Speak button.

Panels opens more: Schematic, Checks, Parts list, Pin table, Floor plan, View, Camera, History, Notes, Help. Drag a panel by its title, resize it from an edge or corner, or pull it to the left or right edge to dock it.

## Your first project

1. Click **Box** in the library. It appears selected.
2. Drag it. It snaps to the grid and to other parts.
3. Change its size in **Properties**, or type `make it 50 mm tall` at the bottom.
4. To make a hole, add a **Cylinder** and move it so it passes through the box. Click the box first, Shift-click the cylinder, and choose **Cut** in Properties. For quick bolt holes, select the box and choose **Drill 4 holes**.
5. Press `Ctrl+S`.

Or click the project name and open a template: REDSENSE prototype, NEUTRIX plant, two-storey house, gear drive or first LED circuit.

## Mouse

| Do this | Result |
| --- | --- |
| Click, Shift-click | Select one, select several |
| Drag a part | Move it. One drag is one undo. |
| Drag empty space, right-drag, wheel | Turn, slide and zoom the view |
| Shift-drag empty space | Box select |
| Double-click a part | Look at it |
| Right-click | Menu |
| Drag a part to "Drop here to delete" | Deletes it, after asking |

The coloured handles on a selected part move, turn or stretch it exactly. Pick which with `1`, `2`, `3`.

## Keys

| Key | Action |
| --- | --- |
| `Q` `W` `E` `M` | Select, wire or wall, draw a shape, measure |
| `1` `2` `3` | Handles: move, turn, size |
| `G` `V` `B` | Drag along the ground, upright, or push and pull |
| Arrows, Page Up, Page Down | Move 10 mm (100 mm in Architecture), or 1 mm with Shift |
| `Del`, `Ctrl+D`, `Ctrl+G`, `Ctrl+Shift+G`, `L` | Delete, duplicate, group, ungroup, lock |
| `Ctrl+A`, `F`, `R` | Select all, look at the selection, reset the view |
| `Ctrl+Z`, `Ctrl+Y`, `Ctrl+S` | Undo, redo, save |
| Hold `Space`, `/` | Talk, type a command |
| `H` `C` `D` | Hand tracking, calibrate, live numbers |
| `Tab` (in the 3D view), `Esc` | Hide all panels, stop or close |

## Machine workspace

Properties holds exact position, rotation, size, material and connections. With two or more parts selected you can align, group, join, cut or keep only the overlap. Mirror, rows and circles of copies, and evenly spaced holes are there too. **Shape** draws an outline to extrude or revolve.

## Architecture workspace

Choose **Wall** and drag. Ends join nearby walls. Add a door or window while a wall is selected and a real opening is cut. Closed walls become rooms with their area shown. The Floor plan panel adds storeys and switches between them.

## View

The View panel has the display modes (hologram, solid, transparent, wireframe, X-ray, blueprint), exploded view, section cut, standard views, and perspective or parallel projection.

## Saving and exporting

Unsaved work is kept automatically and offered back after a crash. Export offers GLB, glTF, STL, OBJ, PLY, parts list, measurement report, floor plan, project file, pin table, connection list, schematic, KiCad netlist and SPICE netlist. Model files are opened again before they are saved, to prove they can be read. For 3D printing choose STL: it is in millimetres.

## If something is wrong

| Problem | Try |
| --- | --- |
| It feels slow | Settings, Quality, Low. Automatic quality also turns glow off by itself. |
| Panels are in odd places | Settings, Reset panels |
| Camera is blocked | Click the camera icon in the address bar and allow it |
| "The microphone is blocked" | The same, for the microphone. Typing always works. |
| Voice is not installed | Run `npm run setup:voice`, then restart |
