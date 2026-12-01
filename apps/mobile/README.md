# OpenHoop app

The Expo app for Android and iPhone. It has native modules, so it runs as a development build, not in Expo Go.

```
npm install
npx expo run:android    # or run:ios on a Mac
npx jest && npm run typecheck
```

| Folder | What is in it |
| --- | --- |
| `src/app` | Screens, one file per route |
| `src/ui` | Shared pieces: theme, cards, charts, sheets |
| `src/data` | The controller and the pure logic behind the screens |
| `src/ble` | Bluetooth on the phone |
| `src/net` | The network gate: every request passes it, all switches start off |
| `src/i18n` | Every text, in English and Dutch |
| `modules` | Native code: smart wake, lab reader, iOS bridge |
| `e2e` | Flows that run on simulated iPhones |

No band needed: choose "Try it without a band" for the demo band.

Licence: GPL-3.0-only.
