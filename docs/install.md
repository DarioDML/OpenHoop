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

If Android says **App not installed** or that the app conflicts with an existing one, the OpenHoop on your phone was built by you or taken from a test build. Those are signed with a different key than the releases, and Android only updates an app with the same key. To move to the releases once:

1. In OpenHoop, go to **You → Copy of your data**, tap **Make a copy** (or **Make a new copy**), choose a passphrase and save the copy.
2. Uninstall OpenHoop and install `OpenHoop-android.apk`.
3. On the pairing screen, or later under **Copy of your data**, choose **Put a copy back** and pick the `.ohbackup` file. The import screen is only for the official app's export.
4. Pair the band again and fill in keys such as the coach key or Strava again; a copy does not hold them.

From then on, every release installs over the top again.

If Play Protect says the app is unknown, choose **Install anyway**. It says so because the app does not come from the Play Store.

To check that a file is the real one, compare it with `SHA256SUMS.txt` of the release, or run `gh attestation verify <file> --repo DarioDML/OpenHoop`.

## iPhone

Apple allows apps from outside the App Store only when they are signed. The `.ipa` is not signed: you sign it yourself, free of charge, with your own Apple ID. You need a computer (Windows, Mac or Linux) once. There are three ways; SideStore is the one we recommend, and the one that was followed on a real iPhone.

### With SideStore (recommended)

SideStore signs and renews apps on the iPhone itself. You need a computer once, for about 20 minutes, to put SideStore on the phone. After that, installing, renewing and updating all happen on the iPhone, and new OpenHoop versions show up in SideStore with an **Update** button.

**What you need**

- The iPhone, with a passcode, on iOS 16.4 or later, and on Wi-Fi. Signing does not work over mobile data.
- The Apple ID of the person who will use the iPhone, with its password. The two-factor code appears on the iPhone.
- A computer and a data cable. On Windows you also need iTunes, the 64-bit version from apple.com; if that gives problems, iTunes or Apple Devices from the Microsoft Store. You never open it: it only brings Apple's USB drivers. On Linux you need `usbmuxd` instead.

**1. Put SideStore on the iPhone (on the computer, once)**

1. Install iTunes (Windows only). Download iloader from [iloader.app](https://iloader.app) and install it; on Windows, take the MSI installer. If SmartScreen warns you, choose **More info → Run anyway**.
2. Restart the computer, so the Apple drivers load.
3. Connect the iPhone with the cable, unlock it, tap **Trust This Computer** and enter the passcode.
4. Open iloader and sign in with the Apple ID. The login is case-sensitive. Enter the two-factor code that appears on the iPhone.
5. Select the iPhone and click **Install SideStore (Stable)**. Wait for the success message and leave the cable in for now.

**2. Switch SideStore on (on the iPhone)**

1. Install **LocalDevVPN** from the App Store.
2. **Settings → General → VPN & Device Management**: tap the Apple ID under **Developer App**, then **Trust**.
3. **Settings → Privacy & Security → Developer Mode**: switch it on. The iPhone restarts; then tap **Turn On** and enter the passcode.
4. Open LocalDevVPN, tap **Connect** and allow the VPN configuration. The **VPN** icon appears at the top. This VPN stays on the phone: it does not connect to your computer or send your traffic to an outside server. It only lets SideStore reach the iPhone's own install service, as if a computer were plugged in.
5. Open SideStore and sign in with the same Apple ID. If it answers **503 Service Temporarily Unavailable**, follow [the steps for a 503](#sidestore-sign-in-gives-a-503).
6. Go to **My Apps** and tap the **7 DAYS** counter next to SideStore. If it asks to revoke or create a signing certificate, tap **Yes** or **Refresh Now**. The phone briefly jumps to the home screen; that is normal.
7. Unplug the cable.

**3. Install OpenHoop**

1. With LocalDevVPN connected, open SideStore, go to **Sources**, tap **+**, enter `https://dariodml.github.io/OpenHoop/source.json` and tap **Add**.
2. Go to **Browse**, open OpenHoop and install it.
3. Open OpenHoop, allow Bluetooth and pair your band.

You can also download `OpenHoop-ios-unsigned.ipa` in Safari and pick it from Files with **My Apps → +**. Adding the source later still works: SideStore recognises the app and updates it in place.

**4. Renew automatically**

The signature lasts 7 days. A daily Shortcuts automation renews it before it runs out:

1. Open **Shortcuts → Automation → + → Time of Day**. Pick a daily time when the phone is on Wi-Fi, for example 03:00 while it charges, and choose **Run Immediately**.
2. Tap **New Blank Automation** and add two actions: **Set VPN** set to **Connect** and **LocalDevVPN**, then **Refresh All Apps** from SideStore.
3. Tap **Done**. Switch off **Notify When Run** if you do not want a notification.
4. The next day, open SideStore → **My Apps**. If SideStore and OpenHoop show **7 DAYS** again, the automation works.

**Updates**

When a new version is out, connect LocalDevVPN, open SideStore → **My Apps** and pull down to refresh. Tap **Update** next to OpenHoop. Your data is kept. You do not need the computer for updates.

**If something goes wrong**

- **iloader does not see the iPhone:** try another cable or USB port, unlock the phone, check that iTunes shows it, and restart the computer.
- **A "pairing file" error, or apps stop renewing:** this can happen after an iOS update or reset. Connect the iPhone to the computer, open iloader → **Manage Pairing File** and click **Place** next to SideStore. This is the only time you need the computer again.
- **The app expired anyway:** connect LocalDevVPN and tap the days counter in SideStore by hand. If that fails, place the pairing file again as above.

The source always lists the newest release and the exact permissions its IPA asks for. AltStore reads the same source.

#### SideStore sign-in gives a 503

Since 20 November 2026 Apple answers **503 Service Temporarily Unavailable** when SideStore introduces itself as `macOS`. Your Apple ID is fine. You can also run into this later: renewing stops with **Your session has expired**, and signing in again gives the 503. Do not delete SideStore or OpenHoop, because deleting OpenHoop also deletes its data.

These steps come from [SideStore issue 1745](https://github.com/SideStore/SideStore/issues/1745), where several people on SideStore 0.7.0 report that they work. We have not followed them on an iPhone ourselves.

1. In SideStore, go to **Settings → User Customizations** and switch off **On-Device Anisette**. Close SideStore from the app switcher and open it again.
2. Go to **Settings → Anisette Servers**, pick `https://mac-ani.jkcoxson.com` and switch off **Enable Auto Rotation**.
3. Go to **Settings → User Customizations → Anisette Client Configuration**. In **Client Info**, change `macOS;` to `Mac OS X;`, leave the rest as it is and tap **Save Overrides**. Do not tap **Reset to Defaults**: that brings the 503 back.
4. Close SideStore from the app switcher, open it, connect LocalDevVPN and sign in.

If you now get **-22410**, Apple finds the Mac version in **Client Info** too old. Set the whole field to `<MacBookPro13,3> <Mac OS X;26.6;25F84> <com.apple.AuthKit/1 (com.apple.akd/1.0)>`, save, and repeat step 4. For any other error, look in the issue above. Do not keep retrying: every attempt is another request to Apple.

### With Sideloadly

The simplest to start with, but you need the computer again every 7 days.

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

### What to know about a free Apple ID

- The signature lasts **7 days**. After that the app does not start until you sign it again: in Sideloadly by repeating the steps, in AltStore with **Refresh All** or automatically, in SideStore with the daily automation above. Your data is kept.
- You can have at most **3 apps** installed this way. With SideStore, SideStore and OpenHoop take two of them.
- **Apple Health** does not work with AltStore or SideStore and a free Apple ID: Apple does not give that permission there. With a paid developer account it does. Whether Sideloadly passes it on with a free Apple ID is not tested. The app says so when it is missing; everything else works.
- **Widgets** count as an extra app ID (a free Apple ID can make 10 per 7 days). If your program asks whether to keep the app extensions, keep them if you want widgets.
- The first time you connect to the band, iOS asks for Bluetooth access: tap **Allow**. If you refused: **Settings → OpenHoop → Bluetooth**. Then iOS asks to pair with the band: tap **Pair**.

## Reporting problems

The iPhone version is built automatically and walked through on simulated iPhones with a simulated band. Tests on a real iPhone have only just started, so expect rough edges. If something does not work, [open an issue](https://github.com/DarioDML/OpenHoop/issues/new/choose) with your phone model, the OS version and what you saw. A screenshot helps; check that it shows nothing you want to keep private.
