# VO₂ max and healthspan

VO2 max and the healthspan pillars are estimates, OpenHoop's own methods (level C). They are not medical values.

VO2 max uses the heart rate ratio method from Uth et al., "Estimation of VO2max from the ratio between HRmax and HRrest - the Heart Rate Ratio Method", Eur J Appl Physiol 2004;91(1):111-115: VO2 max ≈ 15.3 × maximum heart rate ÷ resting heart rate. The resting heart rate is taken awake, as in that study: the lowest five-minute mean of each day while awake and still, and the median of at least 5 days in the last 14. The maximum heart rate comes from your profile; else from your highest steady minute in a recorded activity when that is above the age formula; else from 208 − 0.7 × age (Tanaka et al., J Am Coll Cardiol 2001;37(1):153-156). The factor 15.3 was derived in 10 of 46 well-trained men aged 21 to 51 and tested on the other 36, with a standard error of 2.7 mL/kg/min for a measured maximum and 4.7 for an age-predicted one; the authors say other groups still await direct validation. The app therefore shows an error of at least ±5 mL/kg/min, the standard error of the non-exercise model of Nes et al., Med Sci Sports Exerc 2011;43(11):2024-2030 (5.70 for men, 5.14 for women), and says that estimates from resting heart rate read about 2 mL/kg/min high on average (Molina-Garcia et al., Sports Med 2022;52(7):1577-1597). That value is higher than the resting heart rate of the nights, which the formula was not made for. Without enough days, or without a birth year and a maximum heart rate, the app shows the reason instead of a number.

There are four pillars and no combined score:

- Sleep: the mean of the last 7 nights against the recommendation of at least 7 hours for adults (Watson et al., Sleep 2015;38(6):843-844), against OpenHoop's sleep need, and the sleep consistency.
- Recovery: the mean HRV and resting heart rate of the last 7 nights against your own range (mean ± 1 SD) over the 30 nights before.
- Activity: minutes at or above 40 % of heart rate reserve in the last 7 days against the WHO range of 150 to 300 minutes of moderate activity a week (Bull et al., Br J Sports Med 2020;54(24):1451-1462). A vigorous minute counts once, not twice as in the WHO guideline, so the count is conservative. Below 150 minutes is only judged when all 7 days were measured for at least 10 hours.
- Fitness: the VO2 max estimate against the treadmill reference values per sex and age group in Loe et al., "Aerobic capacity reference data in 3816 healthy men and women 20-90 years", PLoS One 2013;8(5):e64319, Table 2.

Body age is an effective age (level C): your age plus the years that published studies of deaths from any cause put on five habits of the last 28 days. A hazard ratio r is worth 10 × ln(r) years, because the yearly risk of dying rises about 10 % with each year of age (Spiegelhalter, "How old are you, really? Communicating chronic risk through 'effective age' of your body and organs", BMC Med Inform Decis Mak 2016;16:104). That rate is fairly constant between 30 and 95, so the number is less certain under 30. Years are counted against someone who meets the target, so meeting every target gives your own age. Between published points the hazard ratio is interpolated on the log scale; outside them it stays flat.

| Habit | What is read | Study | No years at |
| --- | --- | --- | --- |
| Sleep duration | mean hours asleep, at least 7 nights | Yin et al., J Am Heart Assoc 2017;6(9):e005947: 1.06 per hour under 7. Nothing is counted above 7 hours (Saint-Maurice et al., Sleep 2024;47(3):zsad312) | 7 hours |
| Sleep regularity | mean Sleep Regularity Index, at least 4 days that have one | Windred et al., Sleep 2024;47(1):zsad253, fully adjusted, by fifths of the index | 80.9, the middle fifth |
| Activity | steps a day, or weekly minutes with a vigorous minute counted twice; at least 7 days measured for 10 hours | Paluch et al., Lancet Public Health 2022;7(3):e219-e228; Arem et al., JAMA Intern Med 2015;175(6):959-967 | 8000 steps (6000 from age 60); 150 minutes |
| Strength | logged minutes a week | Momma et al., Br J Sports Med 2022;56(13):755-763 | 0.85, any against none |
| Resting heart rate | the awake resting heart rate of the VO2 max estimate | Zhang et al., CMAJ 2016;188(3):E53-E63: 1.09 per 10 beats a minute | 65 (Quer et al., PLoS One 2020;15(2):e0227709) |

Choices that are OpenHoop's own, and limits:

- Steps and minutes measure the same thing, so only the one that gives the fewer years counts. A step count misses cycling and swimming; heart rate minutes miss easy walking.
- Moderate is zone 1 (40 to 59 % of heart rate reserve) and vigorous zones 2 to 5 (60 % or more), after Garber et al., Med Sci Sports Exerc 2011;43(7):1334-1359. The reserve starts from the resting heart rate of your nights, which is lower than an awake one, so the minutes read on the generous side.
- Strength counts only when a session was logged in the last 90 days: without a log nothing is known. A first session is not spread over weeks from before it. More than 40 minutes a week counts like 40; the rise at high volumes in the published curve rests on few studies and is not used.
- The fifths of the Sleep Regularity Index are placed at the middle of their range; the two outer ones, which have no published centre, at 65 and 90.
- From age 60 the steps curve is flat above 7842, where the published risk levels off.
- Not counted: the VO2 max estimate (it is made from the resting heart rate and would count it twice), zones 4 and 5 on their own (they are inside the minutes) and lean body mass (no published figures per sex were found).
- The habits overlap a little (a low resting heart rate partly reflects activity). No published correction exists, so none is applied.
- The studies are observational. The years say how a value compares; they do not say what changing it will do.
- At least three habits must be measured, your age must be known and the band must have been read in the last 7 days. Until then the Phenotypic Age is shown when it is complete.
- With zones you set yourself, zone 1 still counts as moderate and zones 2 to 5 as vigorous, whatever heart rates you gave them.

The trail shows which way body age moves. Counting back from today there is one point a week for 12 weeks: the body age worked out from the 28 days before that day, set against your age on it, so a birthday never moves it. The newest point is the body age at the top of the screen. A week counts when the band was worn on at least 14 of those 28 days and a body age could be worked out. With 6 counted weeks the direction is the change from the first counted week to now: younger or older from 0.3 years, steady in between. No line is fitted. With fewer weeks the card says how many it has and from which day the trail shows; when the last 2 weeks have none, the trail is paused. The habits whose years changed most between the two ends are listed.

Between blood tests: the change in Phenotypic Age between the first and the newest complete panel, set against the time that passed between them. It needs a full birth date (the age on each draw day, to the day) and two complete panels at least 180 days apart; until then the sheet lists which of the three is missing.

Two more ages are shown beside it and are not part of it:

- Fitness age: the age at which the Loe 2013 mean VO2 max for your sex equals your estimate, on a straight line between the middle of each age group (25 to 75; the 70+ group counts as 70 to 79). It is shown as a band: the VO2 max estimate plus and minus its shown error (at least 5 mL/kg/min), each turned into an age. Outside 25 to 75 it only says "younger than" or "older than". It needs your sex (men or women, as in the reference data) and a VO2 max estimate.
- Phenotypic Age: Levine et al., "An epigenetic biomarker of aging for lifespan and healthspan", Aging 2018;10(4):573-591, with the equations as corrected in Liu et al., PLoS Med 2018;15(12):e1002718 (correction 2019) and the unrounded constants of the BioAge R package (Kwon and Belsky, GeroScience 2021). It uses the newest albumin, creatinine, glucose, CRP (ln, mg/dL), lymphocyte %, MCV, RDW, alkaline phosphatase and white blood cell count you entered, all within 90 days of the newest one, and your age in the year of that newest draw. A missing or older marker is listed instead of a number, and a CRP of 0 is refused because ln(0) does not exist.
