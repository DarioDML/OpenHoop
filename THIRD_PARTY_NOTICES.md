# Third-party notices

## wearable5.0

Source: `wearable5.0`, at commit `8ab57dcd2f72a23f0cf9348c8a9a8cb40ed44fe8`.
Licence: MIT.

Taken from it:

- `packages/protocol/src/schema/whoop5_protocol.json`, the protocol description.
- `packages/protocol/test/golden.json`, the golden test vectors.
- Ported logic in `packages/protocol` (framing, decoders and record layouts).
- Ported logic in `packages/analytics` (scores and signal processing, with their constants).
- The parity fixture generator `packages/analytics/test/gen_parity.py`, which runs the Python code of `wearable5.0` to produce `packages/analytics/test/fixtures/python-parity.json`.

```
MIT License

Copyright (c) 2026 LeonardSEO

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## fflate

Source: `fflate` 0.8.4, https://github.com/101arrowz/fflate.
Licence: MIT.

Taken from it:

- `packages/core/src/donation/deflate.ts`, a port of the streaming level 6 compressor. The licence text is at the top of that file.

## Motion and heart rate from a wrist-worn wearable and labeled sleep from polysomnography

Source: Walch O. "Motion and heart rate from a wrist-worn wearable and labeled sleep from polysomnography" (version 1.0.0). PhysioNet, 2019. https://doi.org/10.13026/hmhs-py35
Standard PhysioNet citation: Goldberger A, Amaral L, Glass L, Hausdorff J, Ivanov PC, Mark R, Mietus JE, Moody GB, Peng CK, Stanley HE. "PhysioBank, PhysioToolkit, and PhysioNet: Components of a new research resource for complex physiologic signals". Circulation 2000;101(23):e215-e220.
Related paper: Walch O, Huang Y, Forger D, Goldstein C. "Sleep stage prediction with raw acceleration and photoplethysmography heart rate data derived from a consumer wearable device". Sleep 2019;42(12):zsz180.
Licence: Open Data Commons Attribution License v1.0 (ODC-By), https://opendatacommons.org/licenses/by/1-0/

The dataset itself is not in this repository. Derived from it:

- The sleep stage coefficients in `packages/analytics/src/stagesModel.ts` and `packages/analytics/src/stagesModelV3.ts`, fitted by `packages/analytics/test/train_stages.py` and `packages/analytics/test/train_stages_v3.py`.
- The validation numbers in `docs/metrics/sleep-stages.md`.

## The Bitbrain Open Access Sleep (BOAS) dataset

Source: López-Larraz E, Sierra-Torralba M, Clemente S, Fierro G, Oriol D, Minguez J, Montesano L, Klinzing JG. "The Bitbrain Open Access Sleep (BOAS) dataset" (version 1.1.3). OpenNeuro ds005555, 2024. https://doi.org/10.18112/openneuro.ds005555.v1.1.3
Licence: CC0 1.0 Universal, as stated in the dataset's `dataset_description.json`, https://creativecommons.org/publicdomain/zero/1.0/

The dataset itself is not in this repository. Derived from it:

- The sleep stage coefficients in `packages/analytics/src/stagesModel.ts` and `packages/analytics/src/stagesModelV3.ts`, fitted by `packages/analytics/test/train_stages.py` and `packages/analytics/test/train_stages_v3.py`, which read its finger pulse wave, head motion and consensus stages.
- The validation numbers in `docs/metrics/sleep-stages.md`.

## Haaglanden Medisch Centrum sleep staging database

Source: Alvarez-Estevez D, Rijsman R. "Haaglanden Medisch Centrum sleep staging database" (version 1.1). PhysioNet. https://doi.org/10.13026/t79q-fr32
Standard PhysioNet citation: Goldberger A, Amaral L, Glass L, Hausdorff J, Ivanov PC, Mark R, Mietus JE, Moody GB, Peng CK, Stanley HE. "PhysioBank, PhysioToolkit, and PhysioNet: Components of a new research resource for complex physiologic signals". Circulation 2000;101(23):e215-e220.
Related paper: Alvarez-Estevez D, Rijsman RM. "Inter-database validation of a deep learning approach for automatic sleep scoring". PLoS One 2021;16(8):e0256111.
Licence: Creative Commons Attribution 4.0 International (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/

The dataset itself is not in this repository. Derived from it:

- The sleep stage coefficients in `packages/analytics/src/stagesModel.ts` and `packages/analytics/src/stagesModelV3.ts`, fitted by `packages/analytics/test/train_stages.py` and `packages/analytics/test/train_stages_v3.py`, which read its ECG and stages.
- The validation numbers in `docs/metrics/sleep-stages.md`.

## A Multi-Night Instantaneous Heart Rate and Accelerometry Dataset with EEG Sleep Stage Labels (BIDSleep)

Source: Song T, Zhang Y, Zhou Z, Dutta J. "A Multi-Night Instantaneous Heart Rate and Accelerometry Dataset with EEG Sleep Stage Labels" (version 1.0.1). PhysioNet, 2026. https://doi.org/10.13026/rees-1092
Standard PhysioNet citation: Goldberger A, Amaral L, Glass L, Hausdorff J, Ivanov PC, Mark R, Mietus JE, Moody GB, Peng CK, Stanley HE. "PhysioBank, PhysioToolkit, and PhysioNet: Components of a new research resource for complex physiologic signals". Circulation 2000;101(23):e215-e220.
Related paper: Song T-A, Zhang Y, Zhou Z, Hou L, Malekzadeh M, Behzad A, Dutta J. "AI-driven sleep staging using instantaneous heart rate and accelerometry: Insights from an Apple Watch study". IEEE Transactions on Biomedical Engineering, 2025. https://doi.org/10.1109/TBME.2025.3612158
Licence: Open Data Commons Attribution License v1.0 (ODC-By), https://opendatacommons.org/licenses/by/1-0/

The dataset itself is not in this repository. Derived from it:

- The coefficients of version 3 of the sleep stages in `packages/analytics/src/stagesModelV3.ts`, fitted by `packages/analytics/test/train_stages_v3.py`.
- The home-night checks of both sleep stage models in `docs/metrics/sleep-stages.md`.

## Aalborg University Wearable Sleep Study (AAUWSS)

Source: Djanian S, Nielsen TD, Nielsen SH, Bruun A. "Aalborg University Wearable Sleep Study (AAUWSS)" (version 1.1). Zenodo, 2025. https://doi.org/10.5281/zenodo.16919071
Related paper: Djanian S, Nielsen TD, Nielsen SH, Bruun A. "Towards real-time sleep stage classification: A deep learning approach leveraging PPG and ECG". Physiological Measurement, 2026. https://doi.org/10.1088/1361-6579/ae5458
Licence: Creative Commons Attribution 4.0 International (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/

The dataset itself is not in this repository, and nothing shipped is fitted on it. Derived from it:

- The check of both sleep stage models on lab nights they had not seen, in `docs/metrics/sleep-stages.md`.

## RecoFit: Exercise Recognition from Wearable Sensors

Source: Microsoft, "Exercise Recognition from Wearable Sensors". https://github.com/microsoft/Exercise-Recognition-from-Wearable-Sensors
Related paper: Morris D, Saponas TS, Guillory A, Kelner I. "RecoFit: using a wearable sensor to find, recognize, and count repetitive exercises". CHI 2014. https://doi.org/10.1145/2556288.2557116
Licence: Community Data License Agreement, Permissive, Version 2.0, https://cdla.dev/permissive-2-0/

The dataset itself is not in this repository. Derived from it:

- The constants of `packages/analytics/src/autoSets.ts` that changed in version 5 of the method, chosen on half of its people.
- The check on the other half in `docs/evidence.md`.

## Capture-24: Activity tracker dataset for human activity recognition

Source: Chan Chang S, Walmsley R, Gershuny J, Harms T, Thomas E, Milton K, Kelly P, Foster C, Wong A, Gray N, Haque S, Hollowell S, Doherty A. "Capture-24: Activity tracker dataset for human activity recognition". University of Oxford, 2021. https://doi.org/10.5287/bodleian:NGx0JOMP5
Licence: Creative Commons Attribution 4.0 International (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/

The dataset itself is not in this repository. Derived from it:

- The count of false sets during real walking and housework in `docs/evidence.md`.
- The check of the calorie estimate over whole days in `docs/evidence.md`.
- The two limits of moving minutes in `packages/analytics/src/motion.ts`, chosen on half of its people, and the check on the other half in `docs/evidence.md`.

## Wrist-Based Energy Expenditure Estimation In-lab Dataset

Source: Wei B, Romano C, Pedram M, Nolan B, Morelli W, Alshurafa N. "Wrist-Based Energy Expenditure Estimation In-lab Dataset". Zenodo, 2025. https://doi.org/10.5281/zenodo.14858226
Related paper: Wei B, Romano C, Pedram M, Nolan B, Morelli WA, Alshurafa N. "Developing and comparing a new BMI inclusive energy expenditure algorithm on wrist-worn wearables". Scientific Reports 2025;15:20060. https://doi.org/10.1038/s41598-025-99963-0
Licence: Creative Commons Attribution 4.0 International (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/

The dataset itself is not in this repository. Derived from it:

- The three constants of the wrist movement part in `packages/analytics/src/energy.ts`.
- Their check in `docs/evidence.md`.

## RELAX: six weeks of wearable and self-reported stress

Source: Halmich C, Jung O, Schmoigl-Tonis M, Schranz C, Kremser W, Kunas B, Laireiter A-R. "A six-week longitudinal dataset of wearable and self-reported stress measurements in working adults". Zenodo, 2026. https://doi.org/10.5281/zenodo.18693288
Licence: Creative Commons Attribution 4.0 International (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/

The dataset itself is not in this repository. Derived from it:

- The comparison of the stress score with how tense people said they were, in `docs/metrics/stress.md`.

## npm packages and fonts

[THIRD_PARTY_LICENSES.txt](THIRD_PARTY_LICENSES.txt) lists the runtime packages of the app, the packages and the command line with their version, licence and licence text, and the copyright and licence lines of the app's three fonts (Inter, JetBrains Mono and Barlow Condensed, SIL Open Font License). It is generated from the two lockfiles: run `npm run notices` after a dependency changes. CI fails when it is out of date.

## Model weights

The only model weights in this repository are the sleep stage coefficients in `packages/analytics/src/stagesModel.ts` and `packages/analytics/src/stagesModelV3.ts`. The data they were fitted on is listed above. The text recognition model used for lab reports is part of the Google ML Kit library named below.

## Native Android libraries

These come from Gradle, not from npm. The libraries they pull in themselves are not listed.

| Library | Version | Licence | Used for |
| --- | --- | --- | --- |
| `androidx.core:core-ktx` | 1.13.1 | Apache-2.0 | Android helpers in the app's own native modules |
| `androidx.work:work-runtime` | 2.12.0 | Apache-2.0 | Background sync and smart wake |
| `androidx.concurrent:concurrent-futures` | 1.1.0 | Apache-2.0 | Background sync and smart wake |

Native libraries added by the lab report import (`apps/mobile/modules/lab-reader`, `expo-image-picker`):

| Library | Version | Licence | Used for |
| --- | --- | --- | --- |
| `com.google.mlkit:text-recognition` | 16.0.1 | Google ML Kit Terms of Service (closed-source binary) | On-device text recognition of photos and scanned PDF pages |
| `com.tom-roush:pdfbox-android` | 2.0.27.0 | Apache-2.0 | Reading the text layer of a PDF on the phone |
| `androidx.exifinterface:exifinterface` | 1.3.7 | Apache-2.0 | Reading photo orientation before downscaling |
| `expo-image-picker` | 58.0.10 | MIT | Taking a photo of a report with the camera |

Native library added by the donation sheet (`expo-web-browser`):

| Library | Version | Licence | Used for |
| --- | --- | --- | --- |
| `expo-web-browser` | 58.1.0 | MIT | Opening the GitHub Sponsors checkout in a Chrome Custom Tab or Safari view over the app |
| `androidx.browser:browser` | 1.6.0 | Apache-2.0 | Chrome Custom Tabs on Android, pulled in by `expo-web-browser` |

Native library added by in-app updates (`expo-intent-launcher`):

| Library | Version | Licence | Used for |
| --- | --- | --- | --- |
| `expo-intent-launcher` | 58.0.3 | MIT | Handing a downloaded and checked update to Android's package installer |

Native library added by journal dictation (`expo-speech-recognition`):

| Library | Version | Licence | Used for |
| --- | --- | --- | --- |
| `expo-speech-recognition` | 58.2.0 | MIT (Copyright (c) 2024 jamsch) | Turning a dictated journal note into text with the phone's own on-device speech recogniser (Android 13 and later) |
