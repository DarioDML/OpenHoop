# Phone buzzes on the band

Calls, the phone's alarms and timers, and the apps you pick can buzz the band. It is for moments when you don't feel your phone in your pocket. Android only, and off until you switch it on.

Nederlands: [phone-buzz.nl.md](phone-buzz.nl.md)

## Set it up

1. In OpenHoop, go to **You & settings → Add-ons**. The card of **OpenHoop Buzz** also opens a page with what it does and what it can see.
2. Tap **Install** and confirm in Android. OpenHoop downloads the add-on from the same release as the app, so **New versions** must be allowed under You & settings → Privacy.
3. Tap **Open notification access** and switch on **OpenHoop Buzz**.
4. Phone buzzes are on now. Tap **OpenHoop Buzz**, then **Choose what buzzes**, and tap **Test buzz** there.

You can also start from **You & settings → Notifications → Phone buzzes on the band**. Switch it on there first, then tap **Install OpenHoop Buzz**. The other steps are the same.

| What | How it buzzes |
| --- | --- |
| A call, also in apps such as WhatsApp | A strong buzz every 3 seconds while it rings, up to 30 seconds |
| A phone alarm or timer | Three strong buzzes every 6 seconds while it rings, up to 30 seconds |
| An app you picked | Two short buzzes, at most once a minute per app |

A double tap on the band stops the buzzing. The phone keeps ringing: the band never answers, declines or snoozes anything.

The band stays still while you are using the phone, when Do Not Disturb holds the notification back, for silent notifications, when the band is off your wrist, and while an ECG is being recorded. Your quiet hours hold back apps and calls; a switch lets calls through, and alarms always buzz. A buzz that can't reach the band within 20 seconds is dropped.

Don't rely on it for anything you must not miss. The band can be out of range or empty. If the connection drops while the phone rings, OpenHoop connects again and goes on.

## Why a separate add-on

Android shows incoming notifications only to an app with **notification access**. Google Play Protect can block apps from outside the Play Store that ask for it. If OpenHoop itself asked for it, some people could no longer install OpenHoop. So a small separate app asks for it, and OpenHoop itself does not.

## What the add-on can and cannot see

- It uses which app a notification is from, whether it is a call or an alarm, and how the app marked it: silent, ongoing, full screen, the summary of a group, or alert only once.
- It never uses, passes on or stores the title or the text. Android does hand the whole notification to any app with this access, so this is a promise you can check in the code: [`BuzzListener.kt`](../apps/mobile/buzz-addon/src/main/java/app/openhoop/buzz/BuzzListener.kt) and [`Decider.kt`](../apps/mobile/buzz-addon/src/main/java/app/openhoop/buzz/Decider.kt).
- It has no internet permission, so it can't send anything, and no Bluetooth permission. It can only ask OpenHoop on the same phone for a buzz, and OpenHoop only listens to an app signed with the same key.
- It keeps your switches, your quiet hours and the list of apps you picked in its own private storage, without extra encryption. It keeps no list of notifications.

## When Google Play Protect blocks the add-on

You may see **App blocked to protect your device**, with the text "This app can request access to sensitive data. This can increase the risk of identity theft or financial fraud."

Google shows it because of the kind of permission, not because it found something in this app. [Google's own page](https://developers.google.com/android/play-protect/warning-dev-guidance) says that in some countries Play Protect automatically blocks apps that ask for notification access when they come from a browser, a messaging app or a file manager. The same page names health and fitness apps that relay notifications to their own wearable as an allowed use.

**Leave Play Protect on.** It protects your phone from real threats, and OpenHoop works without the add-on. What you can do:

1. **Check that the file is the real one.** Download `OpenHoop-Buzz-android.apk` and `SHA256SUMS.txt` from the [releases page](https://github.com/DarioDML/OpenHoop/releases) on a computer. Compare the output of `sha256sum OpenHoop-Buzz-android.apk` (on Windows: `certutil -hashfile OpenHoop-Buzz-android.apk SHA256`) with the line in `SHA256SUMS.txt`. With the GitHub command line, `gh attestation verify OpenHoop-Buzz-android.apk --repo DarioDML/OpenHoop` also proves that it was built from this repository.
2. **Install it from a computer.** Google's page describes the block for files from a browser, a messaging app or a file manager. Switch on USB debugging on the phone, connect it, and run `adb install OpenHoop-Buzz-android.apk` with [Google's platform tools](https://developer.android.com/tools/releases/platform-tools). Switch USB debugging off again afterwards. We have not been able to test this on a phone where the block appears.
3. **Report it.** Open an [issue](https://github.com/DarioDML/OpenHoop/issues) with your country, phone model, Android version and the exact message. Leave out personal details: issues are public.

## When Android says the setting is restricted

From Android 13, Android can refuse notification access to an app that was not installed by a store. To allow it:

1. Try to switch on **OpenHoop Buzz** once, so Android shows its message, and close that message.
2. In OpenHoop, tap **Open App info**. Or go to **Settings → Apps → OpenHoop Buzz** yourself.
3. Tap the three dots at the top right, then **Allow restricted settings**, and follow the steps on the screen.
4. Go back to OpenHoop and tap **Open notification access** again.

## Without the add-on

Everything else in OpenHoop works as before, including the band's own alarm, smart wake and the rest timer.

## Remove it

Go to **You & settings → Add-ons → OpenHoop Buzz** and tap **Remove add-on**, or uninstall it like any other app. Android asks you to confirm. Removing it from OpenHoop also switches phone buzzes off. Your choices are kept, and come back if you install the add-on again. Uninstalling OpenHoop does not remove the add-on.
