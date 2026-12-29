# Electronics

## Wiring

1. Open the **Electronics** workspace and add parts.
2. Press `W`. Pins appear. Drag from one pin to another.
3. Press `Q` when done.

Click a wire to select it, recolour it or delete it. Moving a part takes its wires along. You can also say `connect the LED anode to GPIO 5`.

The **Schematic** panel always shows the same circuit. Click a part or wire there to select it in 3D.

## Checks

The **Checks** panel explains each finding in plain words. Click one to see the parts.

- **Errors:** short circuit, different supplies joined, voltage too high, signal pin over its limit, logic voltage too high, swapped I2C lines, flash-memory pin used, LED without a resistor or bypassed.
- **Warnings:** supplies in parallel, voltage too low, output joined to a supply or to another output, load too big for a pin, input-only pin used as output, part without power, ground missing or not shared, floating MOSFET gate, LED backwards.
- **Notes:** boot pin in use, unused pin wired, no supply wired to a board, loose LED leg.

No findings means none of these known mistakes were found. It does not prove the circuit is safe.

## Simulation

**Run simulation** uses the real ngspice engine, on your computer, to solve steady voltages and currents. It lists every assumption and every part it left out. Boards are treated as fixed supplies and switched pins; code is not run. Sensors, motors, displays and chips are left out. Changes over time are not simulated.

Try the **First LED circuit** template: about 5 mA should flow through the LED.

## Exports

Parts list, pin table and connection list (CSV), schematic (SVG), KiCad netlist (`.net`) and SPICE netlist (`.cir`). The KiCad file follows its published format but has **not** been opened in KiCad, which is not installed here.

## REDSENSE template

A research prototype layout: controller, camera board, optical sensors, light sources, power and enclosure. It is not a medical device, and nothing here is clinically validated. Its sizes are starting points marked as yours to change. Measure your real parts.

## Safety

Lithium batteries can catch fire. Never work on mains voltage from this app's advice. Check every pin against your own board before powering it.
