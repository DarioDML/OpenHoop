# Security

## Reporting a problem

Please do not open a public issue. Use GitHub's private reporting: [report a vulnerability](https://github.com/DarioDML/OpenHoop/security/advisories/new). If you cannot use GitHub, write to the address in [LEGAL.md](LEGAL.md).

This is a one-person project. Expect a first answer within a week and, for anything that puts someone's data at risk, a fix or a clear explanation within 30 days. You are credited if you want to be.

## In scope

- Anything that lets health data leave the phone without the user asking for it
- The encrypted database, its key, exports, widget files and temporary files
- The network gate, the coach key, Strava sign-in
- Bluetooth: another device reading, driving or taking over the session with the band
- The command gate: a way to send a command that should never be sent
- Reading files from outside: lab reports, the official export, the app's own files
- The release process: signing, attestation, workflows

## Not in scope

- The band's firmware and the vendor's apps and servers
- A rooted or jailbroken phone reading app storage
- The iPhone file being unsigned, and pull request builds signed with the public debug key: both are by design
- A number that is wrong: that is a bug, so [open an issue](https://github.com/DarioDML/OpenHoop/issues/new/choose)

## Supported versions

Only the latest release and `master`.
