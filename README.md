# HoloCAD

A 3D design studio in your browser for machines, electronics and buildings. Use a mouse and keyboard, or your bare hands through a webcam, or your voice. Everything runs on your computer.

## First time

You need [Node.js](https://nodejs.org) 22 or newer and Chrome or Edge. Open PowerShell in this folder.

Install:

```powershell
npm install
```

Optional, for voice. This downloads a speech model of about 80 MB, once:

```powershell
npm run setup:voice
```

## Every day

```powershell
npm start
```

Then open <http://localhost:5281>. Keep the PowerShell window open while you work. To stop, press `Ctrl+C` in it. To restart, run the command again.

`npm start` builds the fast version. Voice is about twice as quick there as in the development version.

## Other commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development version at <http://localhost:5280>, which updates as code changes |
| `npm test` | Runs all automatic tests |
| `npm run typecheck` | Checks the code for type mistakes |
| `npm run build` | Makes the finished version in `dist` |
| `npm run preview` | Shows the finished version at <http://localhost:5281> |

Projects are saved in the browser **per address**. A project saved at port 5280 does not appear at port 5281. To move one, use Export, Project file, then "Open a file" in the Projects panel.

## Privacy

- Camera pictures and sound are processed on your computer and never stored or sent.
- The page's security policy blocks requests to every other address. The hand-tracking library tries to send usage statistics to Google; that is blocked too.
- There are no accounts, analytics or paid services. The only downloads are the two setup steps above.

## Guides

[User guide](USER_GUIDE.md) · [Hands](HAND_GESTURE_GUIDE.md) · [Voice](VOICE_COMMAND_GUIDE.md) · [Electronics](ELECTRONICS_GUIDE.md) · [Component facts](COMPONENT_DATABASE_GUIDE.md) · [Limits](ENGINEERING_LIMITATIONS.md) · [Architecture](ARCHITECTURE.md) · [Audit](PROJECT_AUDIT.md) · [Plan](IMPLEMENTATION_PLAN.md)
