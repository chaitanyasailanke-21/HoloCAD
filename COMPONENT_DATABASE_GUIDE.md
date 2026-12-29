# Component facts

There are 95 parts. Facts live in [records.ts](src/knowledge/records.ts), and shapes and pins in [src/parts](src/parts). Each fact shows how far it can be trusted:

| Status | Meaning |
| --- | --- |
| Manufacturer verified | Read from the maker's own page, which is linked |
| Standards based | From a published standard, as quoted in reference tables |
| User supplied | You entered it |
| Estimated | A typical value. Measure yours. |
| Unverified | Believed common, but not confirmed. Check before use. |

Module boards (MAX30102, AS7341 and so on) differ between sellers. Their board size and pin order are unverified even when the chip on them is well documented.

## Add a fact

Add an entry to `RECORDS`:

```ts
'my-sensor': {
  name: 'My sensor', category: 'Sensor', manufacturer: 'Maker', partNumber: 'ABC123',
  status: 'manufacturer verified',
  summary: 'One plain sentence.',
  facts: [['Supply', '3.0 V to 3.6 V'], ['Board size', '20 x 15 mm', 'estimated']],
  source: 'https://maker.example/datasheet.pdf',
  works: ['esp32-devkit'],
},
```

Use `manufacturer verified` only if you read the value in the maker's document and link it. If you are unsure, use `unverified`. Never guess a number.

## Add a part

Add a `PartDef` in the fitting file of `src/parts` (the format is in [types.ts](src/parts/types.ts)): a type, name, workspaces, settings, a `build` function returning solids in millimetres, and `pins` for electronics. Point `knowledge` at your record. It then appears in the library, search, voice and parts list. Run `npm test`: it checks every part for closed shapes and matching facts.

To reuse a design without code, select it and choose **Save part** in Properties.
