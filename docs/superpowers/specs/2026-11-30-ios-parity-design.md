# iOS: same app as on Android, checked in GitHub Actions

30 November 2026. Request from the owner: "Make OpenHoop fully working on iOS as well. I don't have any
Apple devices, so do a full check within GitHub Actions."

## Goal

Everything the Android app does works on iPhone, or the app says in place why it cannot. Every claim is
checked on a GitHub-hosted Mac, because there is no iPhone.

## What exists today

The iOS app builds, the IPA is published unsigned, and CI launches it and looks at one screenshot after
30 seconds. These features are Android only: lab report reading, dictation, the shared health store,
widgets and smart wake. Nothing on iOS has been tapped through, ever.

## Choices

| Part | Choice | Not chosen, and why |
| --- | --- | --- |
| Lab report reading | Swift in `modules/lab-reader`: Vision for text in images, PDFKit for PDF text | ML Kit for iOS: a Google binary for something iOS already has |
| Dictation | The same library, allowed only when `SFSpeechRecognizer` for that language supports on-device recognition | Calling it for any language: iOS falls back to Apple's servers without saying so |
| Apple Health | A small Swift module behind the existing `HealthConnectApi` interface, so sync rules, state and screens are shared | `react-native-healthkit`: a second native runtime (Nitro) for eleven data types |
| Widgets | A WidgetKit extension in Swift, added by our own config plugin. The app writes the same small file it writes on Android, into an app group | `expo-widgets`: it fixes the app group name at build time, and sideloading tools rename the group |
| Smart wake | A delayed Core Bluetooth connection to the band, which iOS honours while the app is suspended. The band alarm stays as the fallback | A silent-audio keep-alive: rejected, it drains the battery and breaks Apple's rules. Background tasks: iOS picks the time |
| Screen-off sessions | `bluetooth-central` background mode | Nothing: an iPhone suspends the app seconds after the screen locks |
| The check | Maestro on a simulator for taps and screens, plus a build in which Core Bluetooth is replaced by Nordic's CoreBluetoothMock and the simulated band from `packages/sim` answers over a local socket | Only unit tests: they never ran the native Bluetooth code. A simulator has no Bluetooth radio |

## What sideloading limits

Users sign the IPA with their own Apple ID. AltStore and SideStore keep only a few permissions for a free
Apple ID: app groups and keychain access groups stay, HealthKit does not (see `ALTCapabilities` in AltSign).
So:

- the IPA is ad-hoc signed with its entitlements, otherwise signing tools see none;
- the app group is looked up at run time from the signed profile, not fixed at build time;
- Apple Health shows "this copy was signed without Apple Health access" when the entitlement is missing.

## What CI cannot show

Apple's radio, the pairing dialog, how long iOS really lets the app run at night, and signing with a real
Apple ID. These stay marked as untested on a real iPhone in the README and in the app.

## Not in scope

iPad layout, App Store submission, Apple Watch, Live Activities.
