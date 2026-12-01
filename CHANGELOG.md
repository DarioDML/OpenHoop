# Changelog

What changed for the people who use OpenHoop. Each version has up to three parts: **New**, **Better numbers** (a value is computed differently, and why) and **Fixes**. Stored days are recomputed when a calculation changes.

## Unreleased

The first release will contain everything in [docs/features.md](docs/features.md).

### Better numbers

- **Before the band is on a wrist:** a band still in its box can send a heart rate made of noise. Records with a skin temperature below 15 °C now hold nothing.
- **Readiness** compares last night with your own last 28 nights and appears after seven of them; 50 is a usual night. The earlier calculations stay as a choice.
- **Stress** uses heart rate variability only from windows with clean beats, because missed beats while moving looked like stress.
- **Calories** add the cost of walking.
- **VO₂ max** uses a resting heart rate measured awake and still, as the study behind it did, instead of the lowest one in sleep.
- **HRV** is held back on a night whose beat times are mostly measurement error.
