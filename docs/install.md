# Install

OpenHoop is not in the Play Store or the App Store. You install it yourself from the [releases page](https://github.com/DarioDML/OpenHoop/releases). Each version has two files:

| File | For |
| --- | --- |
| `OpenHoop-android.apk` | Android 8.0 or later |
| `OpenHoop-ios-unsigned.ipa` | iPhone with iOS 16.4 or later |

The app needs no account and sends nothing unless you switch on a network feature; everything stays on your phone. No band yet, or just looking around? Choose the **demo band** in the app: it acts as if a band were connected.

**Do not install the official WHOOP app** next to OpenHoop. It can update the band's firmware, and from firmware 50.43 the band holds its history back. See [the data lock](band.md#the-data-lock).

## Android

1. Open the releases page on your phone and download `OpenHoop-android.apk`.
2. Open the file. Android asks whether your browser or file manager may install apps: choose **Allow** and go back.
3. Tap **Install**.
4. For a newer version, do the same. Your data is kept.

If Play Protect says the app is unknown, choose **Install anyway**. It says so because the app does not come from the Play Store.

To check that a file is the real one, compare it with `SHA256SUMS.txt` of the release, or run `gh attestation verify <file> --repo DarioDML/OpenHoop`.

## iPhone

Apple allows apps from outside the App Store only when they are signed. The `.ipa` is not signed: you sign it yourself, free of charge, with your own Apple ID. You need a computer (Windows or Mac) once. There are two common programs; pick one.

### With Sideloadly (the simplest)

1. Install [Sideloadly](https://sideloadly.io) on your computer. On Windows you also need iTunes and iCloud, in the version from Apple's website, not from the Microsoft Store.
2. Download `OpenHoop-ios-unsigned.ipa` on your computer.
3. Connect your iPhone with a cable and tap **Trust** on the iPhone.
4. Drag the `.ipa` into Sideloadly, enter your Apple ID and click **Start**.
5. On the iPhone: **Settings → General → VPN & Device Management**, choose your Apple ID and tap **Trust**.
6. **Settings → Privacy & Security → Developer Mode**: switch it on. The iPhone restarts.

### With AltStore

AltStore can renew the app later without a cable, as long as your computer runs AltServer on the same Wi-Fi network.

1. Follow the installation on [altstore.io](https://altstore.io) to put AltServer on your computer and AltStore on your iPhone.
2. Put `OpenHoop-ios-unsigned.ipa` on your iPhone, for example through iCloud Drive or AirDrop.
3. Open AltStore, go to **My Apps**, tap **+** and choose the file.
4. Switch on Developer Mode as in step 6 above.

### With SideStore, including updates

SideStore signs and renews apps on the iPhone itself; a computer is needed only once to set it up. Follow [docs.sidestore.io](https://docs.sidestore.io/docs/installation/install), then add the OpenHoop source so new versions appear in SideStore with an **Update** button:

1. Switch on LocalDevVPN.
2. In SideStore, go to **Sources**, tap **+**, enter `https://dariodml.github.io/OpenHoop/source.json` and tap **Add**.
3. Go to **Browse**, open OpenHoop and install it. An OpenHoop already installed from the IPA is recognised and updated in place; your data is kept.

The source always lists the newest release and the exact permissions its IPA asks for. AltStore reads the same source.

### What to know about a free Apple ID

- The signature lasts **7 days**. After that the app does not start until you sign it again: in Sideloadly by repeating the steps, in AltStore with **Refresh All** or automatically. Your data is kept.
- You can have at most **3 apps** installed this way.
- **Apple Health** does not work with AltStore or SideStore and a free Apple ID: Apple does not give that permission there. With a paid developer account it does. Whether Sideloadly passes it on with a free Apple ID is not tested. The app says so when it is missing; everything else works.
- **Widgets** count as an extra app ID (a free Apple ID can make 10 per 7 days). If your program asks whether to keep the app extensions, keep them if you want widgets.
- The first time you connect to the band, iOS asks for Bluetooth access: tap **Allow**. If you refused: **Settings → OpenHoop → Bluetooth**. Then iOS asks to pair with the band: tap **Pair**.

## Reporting problems

The iPhone version is built automatically and walked through on simulated iPhones with a simulated band. Tests on a real iPhone have only just started, so expect rough edges. If something does not work, [open an issue](https://github.com/DarioDML/OpenHoop/issues/new/choose) with your phone model, the OS version and what you saw. A screenshot helps; check that it shows nothing you want to keep private.
