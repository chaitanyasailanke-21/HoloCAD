import type { Entity } from '../core/model';

/** How far a value can be trusted. Shown beside every fact. */
export type Status = 'manufacturer verified' | 'standards based' | 'user supplied' | 'estimated' | 'unverified';

export interface KnowledgeRecord {
  readonly name: string;
  readonly category: string;
  readonly manufacturer?: string;
  readonly partNumber?: string;
  readonly status: Status;
  readonly summary: string;
  /** Label and value pairs. A value may carry its own status when it differs. */
  readonly facts: readonly (readonly [label: string, value: string, status?: Status])[];
  readonly source?: string;
  readonly works?: readonly string[];
  readonly notes?: string;
}

const MODULE = 'The bare part is documented by its maker. Module boards differ between sellers, so treat the board size and pin order as unverified.';
const REFERENCE = 'Values come from general engineering reference. Check the standard or the supplier before making anything.';

export const RECORDS: Readonly<Record<string, KnowledgeRecord>> = {
  'esp32-devkit': {
    name: 'ESP32-DevKitC V4', category: 'Development board', manufacturer: 'Espressif', partNumber: 'ESP32-DevKitC-32E', status: 'manufacturer verified',
    summary: 'Wi-Fi and Bluetooth microcontroller board with 3.3 V signals.',
    facts: [
      ['Module supply', '3.0 V to 3.6 V'], ['Signal voltage', '3.3 V'], ['Supply current', 'Provide at least 0.5 A'], ['Module size', '18.0 x 25.5 x 3.1 mm'],
      ['Input only', 'IO34, IO35, IO36, IO39, without pull-ups'], ['Boot pins', 'IO0, IO2, IO5, IO12, IO15'], ['Reserved for flash', 'IO6 to IO11'],
      ['With Wi-Fi on', 'ADC2 pins cannot read analogue voltages'], ['Board outline', '54.4 x 27.9 mm', 'estimated'],
    ],
    source: 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-devkitc/user_guide.html', works: ['max30102', 'as7341', 'bmp280', 'bh1750', 'oled', 'ds18b20', 'dht22', 'pir', 'servo', 'led', 'relay', 'led-ring'],
  },
  'esp32-cam': {
    name: 'ESP32-CAM', category: 'Camera board', manufacturer: 'AI-Thinker and others', partNumber: 'ESP32-CAM', status: 'unverified',
    summary: 'ESP32 board with a small camera. It has no USB port, so programming needs a separate USB-to-serial adapter.',
    facts: [['Signal voltage', '3.3 V', 'manufacturer verified'], ['Common supply', '5 V on the 5V pin'], ['Board size', '27 x 40.5 mm'], ['Flash LED', 'Shares IO4']],
    notes: 'Many copies exist. Compare the pin labels with your own board.', works: ['led', 'oled'],
  },
  'arduino-uno': {
    name: 'Arduino Uno R3', category: 'Development board', manufacturer: 'Arduino', partNumber: 'A000066', status: 'manufacturer verified',
    summary: '5 V board with an ATmega328P chip. Good for first projects.',
    facts: [['Digital pins', '14, of which 6 can do PWM'], ['Analogue inputs', '6'], ['Clock', '16 MHz'], ['Signal voltage', '5 V', 'unverified'], ['Input on VIN', '7 V to 12 V', 'unverified'], ['Board outline', '68.6 x 53.4 mm', 'unverified']],
    source: 'https://docs.arduino.cc/hardware/uno-rev3/', works: ['ultrasonic', 'servo', 'relay', 'led', 'dht22', 'ds18b20', 'pir', 'oled', 'led-ring'],
  },
  'arduino-nano': {
    name: 'Arduino Nano', category: 'Development board', manufacturer: 'Arduino', partNumber: 'A000005', status: 'manufacturer verified', summary: 'Small 5 V board that fits a breadboard.',
    facts: [['Board size', '45 x 18 mm'], ['Signal voltage', '5 V', 'unverified'], ['Pin order', 'As drawn', 'unverified']], source: 'https://docs.arduino.cc/hardware/nano/', works: ['ultrasonic', 'servo', 'led', 'dht22', 'oled'],
  },
  'raspberry-pi': {
    name: 'Raspberry Pi 40-pin board', category: 'Single-board computer', manufacturer: 'Raspberry Pi', status: 'unverified', summary: 'Linux computer with a 40-pin header. Its signal pins use 3.3 V.',
    facts: [['Signal voltage', '3.3 V'], ['Header', '40 pins, 2.54 mm apart'], ['Board outline', '85 x 56 mm']], works: ['max30102', 'as7341', 'bmp280', 'bh1750', 'oled', 'led'],
  },
  breadboard: { name: 'Solderless breadboard', category: 'Prototyping', status: 'standards based', summary: 'Five holes in each half row are joined. The long rails carry power.', facts: [['Hole spacing', '2.54 mm']] },
  resistor: { name: 'Axial resistor', category: 'Passive', status: 'estimated', summary: 'Limits current. Voltage = current x resistance.', facts: [['Body, 0.25 W', '6.3 x 2.4 mm'], ['Colour bands', 'Two digits, multiplier, tolerance', 'standards based']] },
  capacitor: { name: 'Capacitor', category: 'Passive', status: 'estimated', summary: 'Stores charge and smooths supplies. Electrolytic types have a positive and a negative leg.', facts: [['Body size', 'Typical, varies with value']] },
  inductor: { name: 'Inductor', category: 'Passive', status: 'estimated', summary: 'Resists sudden changes in current.', facts: [['Body size', 'Typical, varies with value']] },
  potentiometer: { name: 'Potentiometer', category: 'Passive', status: 'estimated', summary: 'A resistor with a sliding middle contact, W.', facts: [['Body', '16 mm typical']] },
  led: { name: '5 mm LED', category: 'Semiconductor', status: 'estimated', summary: 'Lights when current flows from anode to cathode. Always needs a series resistor.', facts: [['Forward voltage', 'About 2 V red, 3 V blue or white'], ['Usual current', '5 mA to 20 mA']] },
  diode: { name: '1N4007', category: 'Semiconductor', manufacturer: 'Vishay and others', partNumber: '1N4007', status: 'manufacturer verified', summary: 'General rectifier diode.', facts: [['Reverse voltage', '1000 V'], ['Current', '1.0 A'], ['Forward voltage', '1.1 V maximum'], ['Package', 'DO-41']], source: 'https://www.vishay.com/docs/88503/1n4001.pdf' },
  zener: { name: 'Zener diode', category: 'Semiconductor', status: 'user supplied', summary: 'Holds a nearly fixed voltage when reverse biased.', facts: [['Voltage', 'The value you enter']] },
  npn: { name: 'NPN transistor', category: 'Semiconductor', manufacturer: 'onsemi', partNumber: 'P2N2222A', status: 'manufacturer verified', summary: 'Switches a load on the ground side with a small base current.', facts: [['P2N2222A', '40 V, 600 mA, TO-92'], ['BC547', 'Pin order as drawn', 'unverified']], source: 'https://www.onsemi.com/pdf/datasheet/p2n2222a-d.pdf' },
  pnp: { name: 'PNP transistor', category: 'Semiconductor', status: 'unverified', summary: 'Switches a load on the supply side.', facts: [['Pin order', 'As drawn. Check your part.']] },
  mosfet: { name: 'N-channel MOSFET', category: 'Semiconductor', manufacturer: 'Infineon, onsemi', partNumber: 'IRLZ44N, 2N7000', status: 'manufacturer verified', summary: 'Switches loads with almost no gate current.', facts: [['IRLZ44N', '55 V, 47 A at 25 °C with cooling, TO-220'], ['IRLZ44N on-resistance', '0.025 Ω at 5 V on the gate'], ['IRLZ44N threshold', '1.0 V to 2.0 V'], ['2N7000', '60 V, 200 mA']], source: 'https://www.infineon.com/dgdl/irlz44n.pdf', notes: 'Threshold is where it only starts to conduct. At 3.3 V on the gate it is not fully on.' },
  ic: { name: 'DIP integrated circuit', category: 'Semiconductor', status: 'unverified', summary: 'Chip in a through-hole package.', facts: [['Pin spacing', '2.54 mm', 'standards based'], ['NE555 and LM358 pins', 'Common pin order']] },
  switch: { name: 'Switch', category: 'Control', status: 'estimated', summary: 'Connects two pins when on.', facts: [['Body size', 'Typical']] },
  battery: { name: 'Battery', category: 'Power', status: 'standards based', summary: 'Nominal voltage. The real voltage falls as it empties.', facts: [['Li-ion cell', '3.7 V nominal, 4.2 V full'], ['18650 size', '18 x 65 mm'], ['AA cell', '1.5 V nominal']], notes: 'Lithium cells need protection against short circuit, overcharge and deep discharge.' },
  tp4056: { name: 'TP4056 charger module', category: 'Power', manufacturer: 'NanJing Top Power', partNumber: 'TP4056', status: 'manufacturer verified', summary: 'Charges one lithium cell from 5 V.', facts: [['Input', '4.0 V to 8.0 V, 5 V typical'], ['Charge voltage', '4.2 V, 1.5 % tolerance'], ['Charge current', 'Up to 1000 mA'], ['Chip package', 'SOP-8'], ['Module outline', '28 x 17 mm', 'unverified']], source: 'https://dlnmh9ip6v2uc.cloudfront.net/datasheets/Prototyping/TP4056.pdf', notes: MODULE, works: ['battery', 'dcdc'] },
  regulator: { name: 'Voltage regulator', category: 'Power', status: 'unverified', summary: 'Turns a higher voltage into a steady lower one. The rest becomes heat.', facts: [['LM7805', '5 V out, needs about 7 V in'], ['AMS1117-3.3', '3.3 V out, needs about 4.6 V in']] },
  dcdc: { name: 'DC-DC converter module', category: 'Power', status: 'unverified', summary: 'Raises or lowers voltage efficiently.', facts: [['Output', 'Drawn as 5 V. Set yours with a meter first.']], notes: MODULE },
  max30102: { name: 'MAX30102 module', category: 'Optical sensor', manufacturer: 'Analog Devices (Maxim)', partNumber: 'MAX30102', status: 'unverified', summary: 'Red and infrared LEDs with a light sensor, read over I2C.', facts: [['Interface', 'I2C'], ['Chip size', '5.6 x 3.3 x 1.55 mm'], ['Chip supply', '1.8 V, plus an LED supply'], ['Module outline', '20.6 x 15.5 mm']], notes: `I could not read the maker's datasheet, so check every value. ${MODULE}`, works: ['esp32-devkit', 'raspberry-pi'] },
  as7341: { name: 'AS7341 module', category: 'Spectral sensor', manufacturer: 'ams OSRAM', partNumber: 'AS7341', status: 'manufacturer verified', summary: 'Measures light in 11 channels over I2C.', facts: [['Chip supply', '1.7 V to 2.0 V, 1.8 V nominal'], ['Chip size', '3.1 x 2.0 x 1.0 mm'], ['Channels', '11'], ['I2C speed', 'Up to 400 kHz'], ['Module input', '3 V to 5.5 V', 'unverified']], source: 'https://ams-osram.com/products/sensor-solutions/ambient-light-color-spectral-proximity-sensors/ams-as7341-11-channel-spectral-color-sensor', notes: MODULE, works: ['esp32-devkit', 'raspberry-pi'] },
  ultrasonic: { name: 'HC-SR04', category: 'Distance sensor', partNumber: 'HC-SR04', status: 'manufacturer verified', summary: 'Measures distance with sound pulses.', facts: [['Supply', '5 V, 15 mA'], ['Range', '2 cm to 4 m'], ['Angle', '15°'], ['Size', '45 x 20 x 15 mm']], source: 'https://cdn.sparkfun.com/datasheets/Sensors/Proximity/HCSR04.pdf', notes: 'Its ECHO pin outputs 5 V, too much for 3.3 V boards without a divider.', works: ['arduino-uno', 'arduino-nano'] },
  ds18b20: { name: 'DS18B20', category: 'Temperature sensor', manufacturer: 'Analog Devices (Maxim)', partNumber: 'DS18B20', status: 'manufacturer verified', summary: 'Digital thermometer on one data wire.', facts: [['Supply', '3.0 V to 5.5 V'], ['Accuracy', '±0.5 °C from -10 to +85 °C']], source: 'https://www.adafruit.com/product/374', works: ['esp32-devkit', 'arduino-uno'] },
  dht22: { name: 'DHT22', category: 'Humidity sensor', partNumber: 'DHT22 / AM2302', status: 'manufacturer verified', summary: 'Temperature and humidity on one data wire.', facts: [['Supply', '3 V to 5 V'], ['Outline', '15.1 x 25 mm', 'unverified']], source: 'https://www.adafruit.com/product/385', works: ['esp32-devkit', 'arduino-uno'] },
  bmp280: { name: 'BMP280 module', category: 'Pressure sensor', manufacturer: 'Bosch Sensortec', partNumber: 'BMP280', status: 'manufacturer verified', summary: 'Air pressure and temperature over I2C or SPI.', facts: [['Chip supply', '1.71 V to 3.6 V'], ['Signal supply', '1.2 V to 3.6 V'], ['I2C address', '0x76 or 0x77'], ['Module outline', '15 x 12 mm', 'unverified']], source: 'https://www.bosch-sensortec.com/products/environmental-sensors/pressure-sensors/bmp280/', works: ['esp32-devkit', 'raspberry-pi'] },
  bh1750: { name: 'BH1750 module', category: 'Light sensor', manufacturer: 'ROHM', partNumber: 'BH1750FVI', status: 'unverified', summary: 'Measures brightness in lux over I2C.', facts: [['Supply', '3 V to 5 V on most modules']], works: ['esp32-devkit', 'raspberry-pi'] },
  pir: { name: 'PIR motion sensor', category: 'Motion sensor', partNumber: 'HC-SR501', status: 'unverified', summary: 'Goes high when a warm body moves nearby.', facts: [['Supply', '4.5 V to 20 V'], ['Output', 'About 3.3 V']], works: ['esp32-devkit', 'arduino-uno'] },
  oled: { name: 'OLED display', category: 'Display', partNumber: 'SSD1306, 0.96 in', status: 'unverified', summary: 'Small 128 x 64 screen over I2C.', facts: [['Supply', '3.3 V to 5 V on most modules'], ['Pin order', 'Some boards swap VCC and GND']], works: ['esp32-devkit', 'arduino-uno', 'raspberry-pi'] },
  relay: { name: 'Relay module', category: 'Output', status: 'unverified', summary: 'Lets a small signal switch a separate circuit.', facts: [['Coil supply', '5 V']], notes: 'Mains voltage can kill. Have a qualified person do any mains wiring.', works: ['arduino-uno', 'esp32-devkit'] },
  servo: { name: 'SG90 micro servo', category: 'Actuator', partNumber: 'SG90', status: 'unverified', summary: 'Turns to an angle set by a pulse signal.', facts: [['Supply', '4.5 V to 6 V'], ['Size', '22.8 x 12.2 x 27 mm']], works: ['arduino-uno', 'esp32-devkit'] },
  'dc-motor': { name: 'Small DC motor', category: 'Actuator', status: 'estimated', summary: 'Spins when powered. Needs a driver and a flyback diode.', facts: [['Size', 'Typical hobby motor']] },
  'stepper-28byj': { name: '28BYJ-48 stepper', category: 'Actuator', partNumber: '28BYJ-48', status: 'unverified', summary: 'Small geared stepper that needs a driver board.', facts: [['Supply', '5 V version']] },
  buzzer: { name: 'Buzzer', category: 'Output', status: 'estimated', summary: 'Makes sound. Active types beep with plain power.', facts: [['Diameter', '12 mm typical']] },
  'led-ring': { name: 'Addressable LED ring', category: 'Lighting', partNumber: 'WS2812 type', status: 'unverified', summary: 'Ring of colour LEDs driven by one data pin.', facts: [['Supply', '5 V'], ['Dimensions', 'The values you enter', 'user supplied']], works: ['arduino-uno', 'esp32-devkit'] },
  connector: { name: 'Pin header', category: 'Connector', status: 'standards based', summary: 'Straight pins on a common grid.', facts: [['Pin spacing', '2.54 mm']] },
  'iso-hex-fasteners': { name: 'Metric hex bolts and nuts', category: 'Fastener', status: 'standards based', summary: 'Sizes follow the ISO 4017 and ISO 4032 series.', facts: [['Example M8', '13 mm across flats, 1.25 mm pitch, 9 mm clearance hole']], notes: REFERENCE },
  'iso-washers': { name: 'Plain washers', category: 'Fastener', status: 'standards based', summary: 'Sizes follow the ISO 7089 series.', facts: [['Example M8', '8.4 mm inside, 16 mm outside, 1.6 mm thick']], notes: REFERENCE },
  'ball-bearings': { name: 'Deep-groove ball bearings', category: 'Motion', status: 'standards based', summary: 'Boundary sizes shared by all makers.', facts: [['Example 608', '8 mm bore, 22 mm outside, 7 mm wide']], notes: REFERENCE },
  'spur-gears': { name: 'Spur gear', category: 'Motion', status: 'standards based', summary: 'Involute teeth with a 20° pressure angle.', facts: [['Pitch diameter', 'Module x teeth'], ['Outside diameter', 'Module x (teeth + 2)'], ['Meshing', 'Both gears need the same module']], notes: 'Tooth roots are simplified. No strength check is made.' },
  springs: { name: 'Compression spring', category: 'Motion', status: 'user supplied', summary: 'Shape only. Spring rate is not calculated.', facts: [] },
  'nema-motors': { name: 'NEMA stepper motor', category: 'Motion', status: 'standards based', summary: 'Mounting pattern shared by most makers.', facts: [['NEMA 17', '42.3 mm face, 31 mm hole spacing, 22 mm boss, 5 mm shaft']], notes: REFERENCE },
  industrial: { name: 'Process equipment', category: 'Industrial', status: 'user supplied', summary: 'Shape and layout only. The sizes are yours.', facts: [], notes: 'No treatment performance, flow, pressure or safety claim is made.' },
  building: { name: 'Building element', category: 'Architecture', status: 'user supplied', summary: 'Shape and layout only. The sizes are yours.', facts: [], notes: 'Not a structural, fire or building-code check. A qualified professional must review real construction.' },
};

/** The record behind a part, if there is one. */
export const recordOf = (key: string | undefined): KnowledgeRecord | undefined => (key ? RECORDS[key] : undefined);

let lookup: (type: string) => string | undefined = () => undefined;
/** Set once by the registry, so this file stays free of geometry code. */
export function linkKnowledge(find: (type: string) => string | undefined): void {
  lookup = find;
}
export const knowledgeFor = (entity: Pick<Entity, 'type'>): KnowledgeRecord | undefined => recordOf(lookup(entity.type));
