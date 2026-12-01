# Donate your data

Raw band data next to the official values for the same days is what makes the scores more accurate. In the app, go to You → Privacy and data → Donate your data (it is also on the Accuracy page):

1. Choose one or more days, or Select all. Days that also have official values are marked "most useful"; import the official export first to get those.
2. Confirm that the data becomes public and tap Donate. The app packs the days into zip files of at most 24 MiB each and saves them in a folder you pick. On Android, Download itself cannot be picked, so create a folder inside it, for example Download/OpenHoop; the app remembers that folder. If you skip the folder, you can save each file through the share menu instead.
3. A prefilled "Data donation" issue opens on GitHub. Attach the files and submit. You need a free GitHub account.

What goes in: the raw band records of the chosen days in the format of wearable5.0's donations (`frames.jsonl`), the official values you imported for those days, OpenHoop's own results for them, a `MANIFEST.json` and a `README.txt`. The band model is in the issue title and every file name.

What stays out: your name and profile, the serial number, Bluetooth address and name of the band and its battery pack (and every raw record that carries them), every piece of a band log line that names one of them or that cannot be read whole, records from before you started wearing the band, journal answers, notes, GPS routes, coach chats, cycle tracking, lab results, body measurements and every other day.

Dates and times are real, because every raw record carries the band's clock. That makes the files personal data about your health, even without your name. The issue is public and linked to your GitHub account. Donated data is shared under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/): anyone may use it for anything.

Your rights over a donation:

- **Who is responsible.** The maintainer of this repository (GitHub user DarioDML, an individual in Belgium) receives the donations and uses them only to fit and check OpenHoop's models. Reach him at dario.demol@outlook.be.
- **Legal basis.** Your consent (GDPR articles 6(1)(a) and 9(2)(a)), given with the checkbox in the app and in the issue form.
- **Withdrawing.** You can withdraw at any time, without a reason: email dario.demol@outlook.be, comment on your issue, or open an issue titled "Privacy request" and leave the data out of it. The maintainer then deletes the issue, deletes his own copies and leaves your data out of every later fit.
- **Limits you should know before you post.** A file attached on GitHub can stay reachable through its direct link until GitHub removes it on request. Copies that other people made in the meantime cannot be recalled.
- **How long.** Donations are kept until you withdraw or the project ends.
- **Other rights.** You can ask for a copy or a correction in the same way, and you can complain to your data protection authority (in Belgium the Gegevensbeschermingsautoriteit).
