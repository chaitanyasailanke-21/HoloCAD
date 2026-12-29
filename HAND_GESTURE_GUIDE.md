# Hand gestures

**Tested with simulated hands only.** Accuracy with your hands, camera and lighting has not been measured. Please treat it as unproven until you have tried it.

## Start

Click **Hands**, then **Start camera**, and allow the camera. The first time, a 20 second calibration learns your reach and your pinch. Repeat it any time with `C`. Sit 40 to 80 cm away, with light in front of you, not behind.

## Gestures

| Gesture | Result |
| --- | --- |
| Point | Moves the cursor. Things you can use light up. |
| Quick pinch | Select a part or press a button |
| Pinch and hold on a part | Grab and move it. It does not jump. |
| Pinch and hold on empty space | Turn the view |
| Both hands pinch, something selected | Spread to resize, or turn. Whichever you clearly do first is used until you let go. |
| Both hands pinch, nothing selected | Zoom and slide the view |
| One open palm, still for 0.7 s | Menu. An amber ring fills while you wait. |
| Two open palms | A box between your hands. Pinch with **one** hand to select what is inside. |
| Pinch a panel's title, edge or corner | Move or resize it. Both hands on one panel also turn it. |
| Pinch and pull inside a list | Scroll |
| Drag a part to the delete zone | Delete, after asking |

## Built-in safety

- If a hand disappears while holding something, the part stays where it was and is released.
- The cursor stops following your fingertip as you pinch, because the bending finger would pull it off small targets.
- The menu does not open over a part you have not selected, or right where you just let go. Move your hand away first.
- Hand movement is smoothed. The values are in [config.ts](src/config.ts).

## Helpful settings

Settings can turn off the palm menu and the drawn hand skeleton, and lock turning to one axis. `D` shows tracking speed, pinch values and confidence.

## A five minute test

1. Move a box onto another. Does the cursor go where you expect?
2. Press ten library rows. How many misses?
3. Let go of a part ten times. Does it ever move as you release?
4. Resize and turn with two hands.
5. Work for a few minutes. Are your arms tired?

If something feels off, note which step, and the numbers shown by `D`.
