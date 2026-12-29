# Architecture

Vite, strict TypeScript, Three.js, plain HTML and CSS. No server.

```
mouse, keys, hands, voice, buttons
              |
           Studio            every action a person can do
              |
         Operations          checked, plain-data changes
              |
        ProjectStore         one unchanging Project, preview, undo
              |
   3D layers, panels, checks, exports    all read the Project
```

## Rules the code keeps

- A `Project` is plain data and never edited in place. `reduce(project, operation)` returns a new one or refuses with a plain message.
- A drag is a *preview*. Letting go commits it once, so it is one undo step. `store.group()` does the same for a voice command.
- 1 unit is 1 mm. Rotation is in degrees.
- Hands and mouse share the same tools, so they behave alike.
- Speech becomes an `Intent`, then an operation. No text is ever run as code.

## Folders in `src`

| Folder | Job |
| --- | --- |
| `core` | Project format, operations, store, units |
| `parts`, `knowledge` | 95 parts, and the facts about them |
| `geometry` | Shapes, solid operations (Manifold), rooms, transforms |
| `circuits` | Nets, rules, schematic, ngspice, reports |
| `scene` | Three.js view, materials, picking, wires, labels |
| `tools` | Drag, handles, snapping, wire, wall, sketch, measure |
| `tracking` | Camera, MediaPipe worker, identity, smoothing, calibration |
| `gestures` | Pinch, two-hand and palm logic, and what each does |
| `voice`, `assistant` | Speech worker, command reading, answers |
| `studio` | Actions, commands, proposals, files |
| `projects`, `exporters` | Saving, templates, model and report files |
| `ui` | Panels, bars, menu, dialogs |
| `app.ts` | Connects all of the above |

[visual.ts](src/visual.ts) holds every colour and glow value of the 3D view. [config.ts](src/config.ts) holds every number that affects feel.

## Hand tracking, step by step

Camera → MediaPipe in a worker → keep left and right apart → One Euro smoothing → pinch value scaled by palm size → state machine per hand (`absent, waitOpen, pointing, closing, pinched, grabbing`) → action. Drawing eases between camera pictures, and only runs when something changed.

## Saving

Projects are stored in the browser's IndexedDB with a format number (now 2). Older files are upgraded on opening. Damaged parts are skipped with a warning instead of losing the project.

## Security

The policy in [vite.config.ts](vite.config.ts) allows only this app's own address. [networkGuard.ts](src/tracking/networkGuard.ts) repeats that inside the workers. The page is also cross-origin isolated, which speech recognition needs to use several processor threads. The development server cannot start those threads, so it uses one.
