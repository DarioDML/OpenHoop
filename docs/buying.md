# Which band should I buy?

**Short answer:** do not buy a band for OpenHoop if you count on sleep and scores without a WHOOP membership. You may only get live heart rate. If you still want to experiment, buy a used 5.0 or MG that you can test before you pay.

No band yet? [Install the app](install.md) and choose the demo band. It is free and shows you what you would get.

## Which one fits you

| You want | Our advice |
| --- | --- |
| To use a 5.0 or MG you already own | Try it. It costs nothing |
| To experiment, or only live heart rate | A 5.0 you can test first |
| To record a 30-second raw ECG as well | An MG, with a strap made for ECG. OpenHoop draws the trace and never interprets it |
| Sleep and scores you can count on | No band for OpenHoop. We cannot promise that they keep coming |
| WHOOP's own scores | WHOOP with a membership. OpenHoop makes its own scores |
| To save money with a 4.0 or older | Not for OpenHoop: it cannot read those bands |

For OpenHoop the ECG is the main difference between the 5.0 and the MG. Both give heart rate, sleep, blood oxygen and skin temperature.

## Why the firmware matters more than the model

Firmware is the software on the band itself. On recent firmware the band shares stored readings, so your nights, only while it holds a valid certificate from WHOOP. WHOOP's app renews it for members. OpenHoop cannot renew it and does not bypass it. We call this the [data lock](band.md#the-data-lock).

| Firmware | What we know |
| --- | --- |
| 50.43 or newer | Needs a valid certificate |
| 50.42 | We have seen one band locked |
| Older | No lock reported so far, but the band cannot tell you either |

A certificate was [reported](https://github.com/OpenStrap/edge/issues/673) to last about 45 days. Do not count on 45 days from the day you buy.

## Before you pay

**New:** a band comes with a [WHOOP membership](https://www.whoop.com/us/en/membership/). When the membership ends, expect the certificate to run out too.

**Used:** assume that you buy only the hardware. The seller's membership is not yours. Ask WHOOP first if you plan to start your own membership on a used band.

Ask the seller:

1. Is it a 5.0 or an MG, and do the strap and charger come with it?
2. What is the full firmware number? In the WHOOP app: the device icon at the top right, then **Device Settings → Advanced**.
3. Is your membership still active, and when did the band last sync?
4. Can I test it with my phone before I pay, or return it if it is locked?

## Test it together

A band remembers one phone. Pairing it with yours ends the pairing with the seller's phone, so ask first. Let the seller sync before you start: a sync with OpenHoop can remove readings from the band.

1. In OpenHoop, tap **Search for bands** and then **Pair** beside the band.
2. **Band connected** shows the firmware and whether the band is locked.
3. Finish the setup, then open **You → Band → Something wrong with the band? → Connection and lock** for the details:

| You see | It means |
| --- | --- |
| **Locked**, or a certificate that is **Expired** | Live heart rate only. Do not buy it for sleep or scores |
| **Unlocked**, with time left | It works now. It can stop when that time runs out |
| Nothing reported, or **Not initialised** | You do not know yet. Connect again after a few minutes |

Live heart rate alone proves nothing: a locked band can show that too.

## When you have it

- Charge it, wear it for an hour and sync. Look again after your first night.
- Choose one app. A band gives each stretch of history once, so WHOOP's app and OpenHoop take readings away from each other.
- **No membership?** Keep WHOOP's app away from the band. It can [update the firmware](https://support.whoop.com/s/article/WHOOP-5-0-MG-Firmware-Release-Notes?language=en_US) by itself. OpenHoop never does.
- **A membership you want to keep using?** Stay with WHOOP's app. It renews the certificate and keeps WHOOP's record complete.
- Do not wipe or restart a locked band. On ours that did not help, and wiping deletes your readings for good.

## What we do not know

We tried [two bands](band.md#what-was-tried). An MG on 50.43.2.0 shared its history while its certificate was valid. A 5.0 worked and later stopped. We do not know how long yours will work, or how a band behaves that was never activated.

Did you buy one? [Tell us how it does](https://github.com/DarioDML/OpenHoop/issues/new?template=band-report.yml), so the next person knows more.

<sub>Last checked on 25 December 2026.</sub>
