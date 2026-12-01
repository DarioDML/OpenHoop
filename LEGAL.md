# Legal notes

This is an explanation of how the project approaches the law. It is not legal advice, and the author is not a lawyer. It may be incomplete or wrong. If a decision depends on it, ask a qualified lawyer in your own country.

## Purpose

OpenHoop exists to let the owner of a WHOOP 5.0 / MG band read the data from that band on hardware and software they control. Its purpose is interoperability: making an independent program work with a device the user owns.

## Basis in EU law

The author lives in Belgium, so the EU framework is the one considered. The relevant text is Directive 2009/24/EC on the legal protection of computer programs.

- Article 5(3) allows a person with the right to use a program to observe, study or test its functioning, in order to determine the ideas and principles behind any element of it, while doing what they are entitled to do with it.
- Article 6 allows reproducing or translating code, without the rights holder's authorisation, where this is indispensable to obtain the information needed to make an independently created program interoperate with other programs. It sets conditions, and it does not allow the information to be used for goals other than interoperability, or to create a substantially similar program.
- Article 8 makes contractual provisions contrary to article 6 null and void.

The Court of Justice of the EU held in SAS Institute v World Programming (C-406/10) that the functionality of a computer program and the format of data files used in it are not, as such, protected by copyright.

Belgium has put these rules in Book XI of the Code of Economic Law: article XI.295 (ideas and principles behind a program and its interfaces are not protected), XI.299 §3 (observe, study and test), XI.300 (decompilation for interoperability) and XI.301 (these rules are mandatory, so a contract cannot set them aside).

Regulation (EU) 2023/2854 (the Data Act), which applies from 12 September 2025, gives the user of a connected product a right to the data that the product generates (article 4). It does not by itself authorise any particular way of reading that data, and it forbids removing technical protection measures (article 11).

These points support the approach. They do not guarantee that every step taken in this project is lawful, and national law and facts matter. The provisions have conditions, and nothing here has been tested in court or reviewed by a lawyer.

## What the project does not do

- It contains no vendor code, firmware, logos or other assets.
- It does not access vendor accounts or vendor servers. The import reads a data export file that the user requested and saved themselves, for interoperability, and keeps its values labelled as the vendor's.
- It does not modify the firmware of a band, and the commands for loading firmware cannot be built in the code.
- It does not circumvent the firmware 50.43+ data lock, and it does not capture, replay, forge or otherwise handle the certificate or any token involved. The commands related to certificates cannot be built in the code.
- It makes no medical claims and is not a medical device.

## Intended purpose

OpenHoop is meant for lifestyle and well-being use, which recital 19 of Regulation (EU) 2017/745 places outside the definition of a medical device. It is not meant for the diagnosis, prevention, monitoring, prediction, prognosis or treatment of any disease. The ECG screen stores and shows the trace the band sends and computes nothing from it.

## No commercial activity

OpenHoop is developed and given away free of charge, with no paid tier, no advertising and no sale of data. Donations are voluntary, buy nothing, and go to the costs of the project (test bands and reference devices).

## Personal data

The app keeps its data on the user's device. The maintainer receives none of it, with one exception: files a user chooses to post in a public "Data donation" issue. For those the maintainer is the controller under the GDPR. [docs/donate-data.md](docs/donate-data.md) says what is collected, on what basis, and how to withdraw. Privacy and data-protection requests go to dario.demol@outlook.be.

## Trademarks

WHOOP is a trademark of its owner. OpenHoop uses the name only to say which hardware it works with ("WHOOP 5.0 / MG band"). OpenHoop is not affiliated with, endorsed by or sponsored by WHOOP, Inc. The score names used in OpenHoop (Readiness, Load, Sleep score) are its own.

## Patents

Patents have not been assessed. This is an open question that must be looked at before any public 1.0 release. The repository is public; that does not make the project a released product.

## Provenance policy

- Every protocol fact the code relies on has a recorded source in [docs/provenance.md](docs/provenance.md), together with the evidence tier the source states and whether it has been verified on the author's own hardware.
- Code is ported only from `wearable5.0`, which is MIT-licensed. The credit and licence text are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- Projects under non-commercial or AGPL licences are used as a source of facts only (for example byte offsets or behaviour). Their code is never copied.
- Some of the facts in the reference project were recorded by it from analysis of the vendor's app, for interoperability. OpenHoop takes the facts and not the code or assets.

## Concerns and takedown requests

If you think something in this repository infringes a right or should not be here, open an issue and describe the material and the right, or write to dario.demol@outlook.be. No formal letter is needed to get an answer. The author replies in good faith, and changes or removes material where the concern is well-founded.
