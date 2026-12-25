# Which band should I buy?

**Already own a WHOOP 5.0 or MG? [Install OpenHoop](install.md) — it is free and reads your band today.** One thing first: if you still use WHOOP's app, try OpenHoop with its demo band, because a band gives each night to one app only and the two would take readings away from each other. This guide is for people **buying a band** to use with OpenHoop.

**The one thing to check before you buy:** on recent firmware a band only shares your nights while it holds a valid certificate (a digital pass) from WHOOP, which members get renewed. Buy a band just to skip a membership and you might get only live heart rate, no sleep or scores. If you want to try anyway, buy a used 5.0 or MG you can test before you pay. No band yet and only curious? [Install the app](install.md) and pick the demo band, free, no hardware needed.

## Which one fits you

| You want | Our advice |
| --- | --- |
| To use a 5.0 or MG you already own, without WHOOP's app | Install OpenHoop. It is free |
| To keep your WHOOP history too | Keep WHOOP's app for syncing. A band feeds one app at a time, so use OpenHoop's demo band |
| To experiment, or you are fine with only live heart rate | A used 5.0 you can test first |
| An ECG trace as well | An MG, with its own ECG strap. OpenHoop draws the line, never reads a rhythm from it, and measures no blood pressure |
| Sleep and scores without a membership, guaranteed | No band can promise that. The certificate decides |
| WHOOP's own scores | WHOOP with a membership. OpenHoop works out its own |
| To save money with a 4.0 or older | Not for OpenHoop: it cannot read those bands |

The 5.0 and the MG both give heart rate, sleep, blood oxygen and skin temperature. The MG can also record an ECG: a line of the heart's electrical signal while you hold still, which OpenHoop draws for you to look at. It records this only while the band is unlocked, and we have not yet tested whether a locked MG still allows it. An ECG needs the MG's own strap; a plain 5.0 strap does not enable it. OpenHoop makes no heart-rhythm judgement and no blood pressure reading from it.

## Why the firmware matters more than the model

Firmware is the software on the band itself. On recent firmware the band shares its stored nights only while it holds a valid certificate from WHOOP. WHOOP's app renews it for members. OpenHoop cannot renew it and does not bypass it. We call this the [data lock](band.md#the-data-lock).

| Firmware | What we have seen | Example versions |
| --- | --- | --- |
| 50.42 and newer | A valid certificate is needed, or the band holds its nights back | 50.43.2.0, 50.42.1.0 |
| Older | No lock reported to us yet, but we have not confirmed a locked-free daily sync, and the band cannot tell you its state | 50.41.1.0 and below |

Treat 50.42 with the same caution as 50.43: we have seen a band locked on it. A certificate was [reported](https://github.com/OpenStrap/edge/issues/673) to last about 45 days, and the clock keeps running while the band is in a drawer, so a band last synced weeks ago may already be past it. Do not count on days from the day you buy.

## Before you pay

**New:** a WHOOP [membership](https://www.whoop.com/us/en/membership/) comes with a band, but a sealed band on its own is not a membership. When the membership ends, expect the certificate to run out too.

**Used:** assume you buy only the hardware. The seller's membership is not yours. Ask WHOOP first if you plan to start your own membership on a used band.

Ask the seller:

1. Is it a 5.0 or an MG? A 4.0 charger or strap will not fit a 5.0 or MG, and a plain strap turns off the MG's ECG, so ask for the matching charger and strap.
2. What is the full firmware number? In WHOOP's app: tap the band image at the top, open **Device Settings**, then scroll down (it may sit under **Advanced**).
3. Is the membership still active, and when did the band last sync?
4. Can I test it with my phone before I pay, or return it if it turns out locked?

Do not let the seller connect the band to WHOOP's app "to check it" right before you buy, and do not install a firmware update: an update can move the band to newer, locking firmware.

## Test it together

A band remembers one phone. Pairing it with yours ends its pairing with the seller's phone, so do this together and with their agreement.

First, the seller: open their phone's Bluetooth settings, pick the band and choose **Forget** or **Unpair**, then let it sync in WHOOP's app one last time. A sync with OpenHoop frees each page from the band as it saves it, so anything not yet synced to the seller is lost.

Then, on your phone:

1. Install OpenHoop and open it. On a fresh install you reach the pairing step during setup; if you already tried the demo band, go to the band page and choose to pair another band.
2. Tap **Search for bands**. When the band appears, tap **Pair** next to it.
3. A sheet asks **"Since when have you worn this band?"**. OpenHoop never stores readings from before that date, which keeps the seller's older data out of your archive. It works by whole days in your time zone, not by the hour, so it cannot keep out the seller's unsynced readings from the chosen day itself: a later sync can still store those. Agree with the seller before you sync. Set the date and tap **Pair the band**.
4. The **Band connected** screen shows the model, firmware and a **Lock state** row. **This screen does not sync and does not change the band's data**, so you can read it safely. **Locked** means live heart rate only: stop here and do not buy it for sleep or scores. **Open** means the band is not holding its history back right now, but on its own that does not prove a history sync will work, so confirm it with step 5.
5. To confirm it shares history, and to read the certificate time left, tap **Continue**. This starts a sync, so do it only with the seller's agreement: it frees pages from the band as it saves them. If nights come in and the **Data lock** details show days remaining, the band is sharing. On firmware **before 50.42** the band reports no timer at all, so the days-left figure is simply unavailable there; judge those bands by whether the sync brings any nights.
6. To reach the **Data lock** details after the sync, open the **Sleep**, **Training** or **Health** tab, tap the band icon at the top, then **Something wrong with the band? → Connection and lock**.

| You see on the band page | It means |
| --- | --- |
| **Data lock: Locked**, or **Certificate time left: Expired (0 s)** | Live heart rate only. Do not buy it for sleep or scores |
| **Data lock: Unlocked**, with a time such as **12 d (…s)** left, and nights that synced in | It is sharing now. It can stop when that time runs out |
| **Not initialised**, or **Known at the next connection** | Not answered yet. Tap **Sync now** on the band page and look again |

Prefer a laptop? The read-only [`triage`](band.md#from-a-computer) command prints the firmware, the lock flag and the certificate days left without storing any readings. But it bonds the band to that laptop, and a band keeps one bond only, so the pairing you made on the phone stops working. To use the phone again afterwards, remove the band in the phone's Bluetooth settings, put the band back in pairing mode, and pair it once more in OpenHoop. `triage` also cannot read the timer on firmware before 50.42.

Live heart rate on its own proves nothing: a locked band shows that too.

## When you have it

- Charge it, wear it for an hour and sync. Look again after your first night. [Readiness](metrics.md) needs seven earlier complete nights before it shows a number.
- Use one app. A band gives each stretch of history once, so WHOOP's app and OpenHoop take readings from each other.
- **No membership?** Keep WHOOP's app away from the band. It can [update the firmware](https://support.whoop.com/s/article/WHOOP-5-0-MG-Firmware-Release-Notes?language=en_US) on its own, which may move you to locking firmware. OpenHoop never updates firmware.
- **A membership you want to keep?** Stay with WHOOP's app: it renews the certificate and keeps WHOOP's record whole. Try OpenHoop only with the demo band.
- Do not wipe or restart a locked band. On the one we tried it did not help, and a wipe deletes your readings for good.

## What we do not know

We tried [two bands](band.md#what-was-tried): one MG and one 5.0, on two phones. The MG on 50.43.2.0 shared its history while its certificate was valid; a 5.0 shared and later stopped. We have not confirmed whether older firmware syncs day to day without a lock, whether a locked MG still records an ECG, or how a band behaves that was never activated. How long yours will share depends on its certificate, which only WHOOP controls.

Bought one? [Tell us how it does](https://github.com/DarioDML/OpenHoop/issues/new?template=band-report.yml), so the next person knows more.

<sub>Last checked on 25 December 2026.</sub>
