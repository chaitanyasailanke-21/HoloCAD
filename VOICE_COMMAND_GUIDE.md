# Voice commands

Voice is optional. Everything you can say can also be typed in the line at the bottom.

## Setup

```powershell
npm run setup:voice
```

This downloads the Whisper `base.en` speech model once and checks its fingerprint. After that, speech is recognised on your computer. HoloCAD does **not** use the browser's own speech service, which may send sound to a remote server.

## Speaking

- Click **Speak**, talk, and stop. It ends by itself after a silence, or click again.
- Or hold **Speak**, or hold `Space` in the 3D view, while talking.
- **Cancel** or `Esc` throws the recording away.

The words heard, the action taken and the result appear in the Assistant panel. In the built app a command takes roughly 2 to 3 seconds; the first also loads the model (about 7 seconds). The development version takes about 5.

## Examples

| Say | Result |
| --- | --- |
| Add a box 80 by 40 by 60 millimetres | Adds it at that size |
| Add three M8 bolts | Adds three |
| Create a 24 tooth gear | Adds a gear |
| Rotate this by 45 degrees | Turns the selection |
| Make it 50 millimetres tall | Changes one size |
| Move it 20 millimetres right | Moves it |
| Make this aluminium | Changes the material |
| Create four holes on the box | Drills them |
| Connect the LED anode to GPIO 5 | Adds a wire |
| Create a bracket for this | Shows a proposal. Change its numbers, then say "create it". |
| Create an enclosure for the electronics | Proposes a case around every electronic part |
| Create a two-floor building | Proposes a building |
| What can I connect to this? | Answers from the component facts |
| Check my circuit, simulate | Runs the wiring checks or ngspice |
| Explode this assembly, show the top view, wireframe mode | Changes the view |
| Undo, save, export as STL | As it says |

## Rules it follows

- Speech becomes one of a fixed list of actions. Nothing you say is ever run as code.
- If more than one part fits, it asks one short question.
- Deleting asks first. Say "yes" or "no".
- It says "done" only after the project has really changed.
- One command is one undo.

English only.
