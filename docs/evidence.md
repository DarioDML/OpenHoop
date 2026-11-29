# Evidence behind OpenHoop's methods

This file lists the studies behind each method OpenHoop uses, how deeply each one was read, and what in the code or the copy rests on it. Citations are copied from the linked record. A number that sets a constant or a sentence the user reads is checked against the paper before it is coded; when the paper says something else, the constant or the copy changes and the row says so.

**Depth**, how much of the source was read:

- **full text**: the paper itself.
- **abstract**: only the abstract.
- **snippet**: a quoted passage, for example from a search result.
- **fetched summary**: a summary of the full text made by a tool, not the paper itself.
- **depth not recorded**: cited before this file existed, depth unknown.
- **not read**: the paper itself was not read; cited for a standard definition.

**Type**: meta-analysis, systematic review, validation study, cohort, trial, lab study, consensus, method reference.

## How calculations are chosen

Some values can get an alternative calculation beside the current one. The current calculation stays the default for everyone. Before switching, the user sees a preview from their own last 90 days: both calculations day by day, the average difference, how many days would land in a different band (Readiness high, medium or low; every other value its own normal range), and the largest single-day change. Below 14 days with both values the preview says how many more nights it needs, and when every day differs by less than the screen shows it says there is no visible difference. Switching recalculates the history, and the user can switch back at any time. The screen shows no agreement statistics.

The developer command `openhoop compare` judges each calculation night by night against an imported official export. It uses the nights every calculation and the export share, fits on the older two-thirds and judges the newest third. An alternative counts as no worse only when its mean absolute error is no higher and its concordance correlation coefficient (CCC) and its CCC on z-scores (each series standardised with its own mean and SD of the fitting nights) are no lower than the current calculation's. Below 10 held-out nights it gives no verdict.

| Study | Year | n | Type | Depth | Link | Used for |
| --- | --- | --- | --- | --- | --- | --- |
| Lin LI. A concordance correlation coefficient to evaluate reproducibility. Biometrics 45(1):255-268 | 1989 | not applicable | method reference | not read | [PubMed 2720055](https://pubmed.ncbi.nlm.nih.gov/2720055/) | CCC in `openhoop compare`, with moments over n as the coefficient is usually cited from this paper; the paper itself was not available to confirm the denominator |
| Bland JM, Altman DG. Statistical methods for assessing agreement between two methods of clinical measurement. Lancet 1(8476):307-310 | 1986 | not applicable | method reference | full text | [PubMed 2868172](https://pubmed.ncbi.nlm.nih.gov/2868172/) | Bias and limits of agreement in `openhoop compare`: mean difference ± 1.96 × SD of the differences. The paper defines the limits as ± 2 SD and gives 1.96 as the more precise value for Normal differences; the tool uses 1.96 |
| Dial MB, Hollander ME, Vatne EA, Emerson AM, Edwards NA, Hagen JA. Validation of nocturnal resting heart rate and heart rate variability in consumer wearables. Physiol Rep 13(16):e70527 | 2025 | 13 adults, 536 nights | validation study | full text | [PMC12367097](https://pmc.ncbi.nlm.nih.gov/articles/PMC12367097/) | The agreement statistics `openhoop compare` reports |

## Methods this series leaves unchanged

Stress, calories, sleep stages and VO2 max (version 1) keep their current calculation. Their explain sheets now name these studies in a "Based on" line. The current calculations of Readiness and Sleep score name the reference project their formulas and constants come from, and the maximum heart rate behind Load names Tanaka 2001, in their explain sheets and on the calculation screen.

| Study | Year | n | Type | Depth | Link | Used for |
| --- | --- | --- | --- | --- | --- | --- |
| Task Force of the European Society of Cardiology and the North American Society of Pacing and Electrophysiology. Heart rate variability: standards of measurement, physiological interpretation and clinical use. Circulation 93(5):1043-1065 | 1996 | not applicable | consensus | depth not recorded | [PubMed 8598068](https://pubmed.ncbi.nlm.nih.gov/8598068/) | Stress: the 5-minute window |
| Munoz ML, van Roon A, Riese H, et al. Validity of (ultra-)short recordings for heart rate variability measurements. PLoS One 10(9):e0138921 | 2015 | 3,387 adults | validation study | abstract | [PMC4586373](https://pmc.ncbi.nlm.nih.gov/articles/PMC4586373/) | Stress: RMSSD from a short window |
| Leys C, Ley C, Klein O, Bernard P, Licata L. Detecting outliers: do not use standard deviation around the mean, use absolute deviation around the median. J Exp Soc Psychol 49(4):764-766 | 2013 | not applicable | method reference | depth not recorded | [doi:10.1016/j.jesp.2013.03.013](https://doi.org/10.1016/j.jesp.2013.03.013) | Stress: median and 1.4826 × MAD as the personal centre and spread |
| Keytel LR, Goedecke JH, Noakes TD, et al. Prediction of energy expenditure from heart rate monitoring during submaximal exercise. J Sports Sci 23(3):289-297 | 2005 | 115 regular exercisers | lab study | abstract | [PubMed 15966347](https://pubmed.ncbi.nlm.nih.gov/15966347/) | Calories: active minutes |
| Mifflin MD, St Jeor ST, Hill LA, et al. A new predictive equation for resting energy expenditure in healthy individuals. Am J Clin Nutr 51(2):241-247 | 1990 | 498 healthy adults | lab study | abstract | [PubMed 2305711](https://pubmed.ncbi.nlm.nih.gov/2305711/) | Calories: resting energy |
| Walch O, Huang Y, Forger D, Goldstein C. Sleep stage prediction with raw acceleration and photoplethysmography heart rate data derived from a consumer wearable device. Sleep 42(12):zsz180 | 2019 | 31 people | validation study | full text | [PMC6930135](https://pmc.ncbi.nlm.nih.gov/articles/PMC6930135/) | Sleep stages: the model design and its training data |
| Uth N, Sørensen H, Overgaard K, Pedersen PK. Estimation of VO2max from the ratio between HRmax and HRrest: the Heart Rate Ratio Method. Eur J Appl Physiol 91(1):111-115 | 2004 | 46 well-trained men (factor 15.3 from 10 of them, tested on the other 36) | lab study | abstract | [PubMed 14624296](https://pubmed.ncbi.nlm.nih.gov/14624296/) | VO2 max: 15.3 × maximum ÷ resting heart rate |
| Tanaka H, Monahan KD, Seals DR. Age-predicted maximal heart rate revisited. J Am Coll Cardiol 37(1):153-156 | 2001 | 351 studies, 18,712 subjects | meta-analysis | abstract | [PubMed 11153730](https://pubmed.ncbi.nlm.nih.gov/11153730/) | Maximum heart rate without a profile value: 208 − 0.7 × age |
| LeonardSEO. wearable5.0, an MIT-licensed reference implementation of the band protocol and scores, commit 8ab57dc | 2026 | not applicable | method reference | full text | [GitHub](https://github.com/LeonardSEO/wearable5.0) | Readiness and Sleep score: the formulas and the default constants in `Calibration` |

## Beat quality

Nightly HRV, resting heart rate and breathing rate each have an alternative a user may choose after the preview: "Stricter beat cleaning" (`hrv.rmssd5m@2`), "Average of the three calmest blocks" (`rhr.low3x5m@1`) and "Clear breaths only" (`resp.rsa@2`). The default stays version 1 of each. Every night also stores the share of beats the HRV calculation in use set aside.

Stricter beat cleaning sets an interval aside when it lies more than 16 bpm from the median of the 7 intervals around it, and uses an interval only when the two before and the two after it are normal too. A 5-minute window counts when the accepted intervals cover at least 75 % of it and it has fewer than 3 restless seconds (the sleep module's rule: motion above 3 × the period's median, at least 0.015 g). 0.70 and 0.80 run as developer probes only. Liang et al. define the valid share by time, the sum of valid intervals over the window, so version 2 does the same instead of counting beats against the heart rate. Its authors declare no conflicts of interest. The 16 bpm limit is relative to heart rate, so it is stricter than the current 200 ms step at fast heart rates and looser at slow ones: at 50 bpm an interval up to about 24 % short still counts as normal, so a premature beat and the pause after it can stay in and raise HRV on that night. The preview shows the effect on the user's own nights before they switch. Natarajan et al. keep a window only without motion above "a set threshold" and do not give it, so the restless rule is OpenHoop's own choice.

The robust resting heart rate and the breathing peak gate are OpenHoop's own design: no study compares definitions of nightly resting heart rate, and no study sets a peak share for breathing windows. On seeded synthetic data a clean breathing peak holds about 0.19 of the band's power and white interval noise at most 0.09, so the gate is 0.10. Both ship as alternatives a user may choose after the preview; the default stays version 1.

| Study | Year | n | Type | Depth | Link | Used for |
| --- | --- | --- | --- | --- | --- | --- |
| Dial MB, Hollander ME, Vatne EA, Emerson AM, Edwards NA, Hagen JA. Validation of nocturnal resting heart rate and heart rate variability in consumer wearables. Physiol Rep 13(16):e70527 | 2025 | 13 adults, 536 nights | validation study | full text | [PMC12367097](https://pmc.ncbi.nlm.nih.gov/articles/PMC12367097/) | The scale of nightly RMSSD and resting heart rate agreement against a chest-strap reference; nocturnal resting heart rate as a validated value. "Based on" line of both resting heart rate calculations |
| Miller DJ, Sargent C, Roach GD. A Validation of Six Wearable Devices for Estimating Sleep, Heart Rate and Heart Rate Variability in Healthy Adults. Sensors (Basel) 22(16):6317 | 2022 | 53 adults, one night | validation study | full text | [PMC9412437](https://pmc.ncbi.nlm.nih.gov/articles/PMC9412437/) | Context: the vendor's band was the only device compared on its raw beat intervals |
| Cao R, Azimi I, Sarhaddi F, Niela-Vilen H, Axelin A, Liljeberg P, Rahmani AM. Accuracy Assessment of Oura Ring Nocturnal Heart Rate and Heart Rate Variability in Comparison With Electrocardiography in Time and Frequency Domains: Comprehensive Analysis. J Med Internet Res 24(1):e27487 | 2022 | 35 healthy adults | validation study | full text | [PMC8808342](https://pmc.ncbi.nlm.nih.gov/articles/PMC8808342/) | Absolute RMSSD does not carry over between devices, so HRV is judged against the user's own nights |
| Liang T, Yilmaz G, Soon CS. Deriving Accurate Nocturnal Heart Rate, rMSSD and Frequency HRV from the Oura Ring. Sensors (Basel) 24(23):7475 | 2024 | 114 adults | validation study | full text | [PMC11644394](https://pmc.ncbi.nlm.nih.gov/articles/PMC11644394/) | Averaging 5-minute values over 30 minutes or the whole night improved accuracy; about 80 % valid intervals per 5-minute segment, defined by time (the 0.80 probe and the time-based share of version 2); at least twenty 5-minute segments per night. "Based on" line of both HRV calculations |
| Natarajan A, Su HW, Heneghan C. Assessment of physiological signs associated with COVID-19 measured using wearable devices. NPJ Digit Med 3(1):156 | 2020 | 2,745 people with COVID-19 | cohort | full text | [PMC7705652](https://pmc.ncbi.nlm.nih.gov/articles/PMC7705652/) | A device maker's published pipeline: beat intervals kept only without motion and above 70 % coverage of a 5-minute window (the motion gate and the 0.70 probe), the night median of 5-minute RMSSD, and no breathing rate without a clear breathing rhythm (the breathing peak gate) |
| Nuuttila OP, Kyröläinen H, Kokkonen VP, Uusitalo A. Morning versus Nocturnal Heart Rate and Heart Rate Variability Responses to Intensified Training in Recreational Runners. Sports Med Open 10(1):120 | 2024 | 24 recreational runners | trial | full text | [PMC11541970](https://pmc.ncbi.nlm.nih.gov/articles/PMC11541970/) | Whole-night windows rather than an end-of-sleep segment, which barely responded to an overload block |
| Altini M, Kinnunen H. The Promise of Sleep: A Multi-Sensor Approach for Accurate Sleep Stage Detection Using the Oura Ring. Sensors (Basel) 21(13):4302 | 2021 | 106 people, 440 nights | validation study | full text | [PMC8271886](https://pmc.ncbi.nlm.nih.gov/articles/PMC8271886/) | The artefact rule of version 2: more than 16 bpm from the 7-point median around an interval, and two normal intervals before and after it |
| Lipponen JA, Tarvainen MP. A robust algorithm for heart rate variability time series artefact correction using novel beat classification. J Med Eng Technol 43(3):173-181 | 2019 | simulated artefacts and real ectopic beats | validation study (by the method's authors) | abstract | [PubMed 31314618](https://pubmed.ncbi.nlm.nih.gov/31314618/) | Considered and not implemented: its threshold constants could not be checked against the full text |
| Charlton PH, Birrenkott DA, Bonnici T, Pimentel MAF, Johnson AEW, Alastruey J, Tarassenko L, Watkinson PJ, Beale R, Clifton DA. Breathing Rate Estimation From the Electrocardiogram and Photoplethysmogram: A Review. IEEE Rev Biomed Eng 11:2-20 | 2018 | 196 publications | systematic review | full text | [PubMed 29990026](https://pubmed.ncbi.nlm.nih.gov/29990026/) | Breathing rate from the rhythm breathing leaves in the beat intervals; quality checks that give no rate when the breathing modulation is too weak. "Based on" line of both breathing calculations |
| Jung H, Kim D, Choi J, Joo EY. Validating a Consumer Smartwatch for Nocturnal Respiratory Rate Measurements in Sleep Monitoring. Sensors (Basel) 23(18):7976 | 2023 | 195 patients | validation study | abstract | [PMC10536355](https://pmc.ncbi.nlm.nih.gov/articles/PMC10536355/) | Context: a wrist device's night-mean breathing rate had a root-mean-square error of 1.13 breaths per minute against polysomnography |

## Personal baselines

_Added with feature/personal-baselines._

## Sleep regularity

_Added with feature/sleep-regularity._

## Training trends

_Added with feature/training-trends._

## Strength

_Added with feature/strength-evidence._
