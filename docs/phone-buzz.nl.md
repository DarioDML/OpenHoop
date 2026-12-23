# Je telefoon voelen op de band

Oproepen, de wekkers en timers van je telefoon en de apps die je kiest kunnen de band laten trillen. Het is bedoeld voor momenten waarop je je telefoon niet voelt in je broekzak. Alleen op Android, en uit tot je het aanzet.

English: [phone-buzz.md](phone-buzz.md)

## Instellen

1. Ga in OpenHoop naar **Jij en instellingen → Add-ons**. De kaart van **OpenHoop Buzz** opent ook een pagina met wat de add-on doet en wat hij kan zien.
2. Tik op **Installeren** en bevestig in Android. OpenHoop haalt de add-on uit dezelfde release als de app, dus **Nieuwe versies** moet aan staan bij Jij en instellingen → Privacy.
3. Tik op **Open meldingentoegang** en zet **OpenHoop Buzz** aan.
4. Het trillen staat nu aan. Tik op **OpenHoop Buzz**, dan op **Kies wat laat trillen**, en tik daar op **Testtrilling**.

Je kunt ook beginnen bij **Jij en instellingen → Meldingen → Telefoon voelen op de band**. Zet het daar eerst aan en tik dan op **Installeer OpenHoop Buzz**. De andere stappen zijn hetzelfde.

| Wat | Hoe het trilt |
| --- | --- |
| Een oproep, ook in apps zoals WhatsApp | Een sterke trilling om de 3 seconden zolang het belt, hooguit 30 seconden |
| Een wekker of timer van de telefoon | Drie sterke trillingen om de 6 seconden zolang die afgaat, hooguit 30 seconden |
| Een app die je koos | Twee korte trillingen, hooguit één keer per minuut per app |

Dubbel tikken op de band stopt het trillen. De telefoon blijft overgaan: de band neemt nooit op, weigert niets en zet niets op sluimeren.

De band blijft stil terwijl je de telefoon gebruikt, als Niet storen de melding tegenhoudt, bij stille meldingen, als de band niet om je pols zit en terwijl er een ECG wordt opgenomen. Je stille uren houden apps en oproepen tegen; met een schakelaar laat je oproepen toch door, en wekkers trillen altijd. Een trilling die de band niet binnen 20 seconden bereikt, vervalt.

Vertrouw er niet op voor iets wat je echt niet mag missen. De band kan buiten bereik of leeg zijn. Valt de verbinding weg terwijl de telefoon overgaat, dan verbindt OpenHoop opnieuw en gaat het trillen verder.

## Waarom een aparte add-on

Android laat binnenkomende meldingen alleen zien aan een app met **meldingentoegang**. Google Play Protect kan apps van buiten de Play Store die daarom vragen blokkeren. Als OpenHoop er zelf om vroeg, konden sommige mensen OpenHoop niet meer installeren. Daarom vraagt een kleine aparte app erom, en OpenHoop zelf niet.

## Wat de add-on wel en niet ziet

- De add-on gebruikt van welke app een melding komt, of het een oproep of een wekker is, en hoe de app de melding markeerde: stil, doorlopend, op het hele scherm, samenvatting van een groep of maar één keer waarschuwen.
- De titel en de tekst worden nooit gebruikt, doorgegeven of bewaard. Android geeft wel de hele melding aan elke app met deze toegang, dus dit is een belofte die je in de code kunt nakijken: [`BuzzListener.kt`](../apps/mobile/buzz-addon/src/main/java/app/openhoop/buzz/BuzzListener.kt) en [`Decider.kt`](../apps/mobile/buzz-addon/src/main/java/app/openhoop/buzz/Decider.kt).
- De add-on heeft geen toestemming voor internet en kan dus niets versturen, en ook geen toestemming voor bluetooth. Hij kan alleen OpenHoop op dezelfde telefoon om een trilling vragen, en OpenHoop luistert alleen naar een app die met dezelfde sleutel is ondertekend.
- Je schakelaars, je stille uren en de lijst van gekozen apps staan in de eigen privéopslag van de add-on, zonder extra versleuteling. Er wordt geen lijst van meldingen bijgehouden.

## Als Google Play Protect de add-on blokkeert

Je ziet dan misschien dat de app geblokkeerd is om je apparaat te beschermen. In het Engels staat er: "This app can request access to sensitive data. This can increase the risk of identity theft or financial fraud."

Google toont dat vanwege het soort toestemming, niet omdat er iets gevonden is in deze app. Op [Google's eigen pagina](https://developers.google.com/android/play-protect/warning-dev-guidance) (Engels) staat dat Play Protect in sommige landen automatisch apps blokkeert die om meldingentoegang vragen en uit een browser, een berichtenapp of een bestandsbeheerder komen. Dezelfde pagina noemt gezondheids- en fitnessapps die meldingen doorgeven aan hun eigen wearable als toegestaan gebruik.

**Laat Play Protect aan staan.** Het beschermt je telefoon tegen echte dreigingen, en OpenHoop werkt ook zonder de add-on. Wat je kunt doen:

1. **Controleer of het bestand echt is.** Download `OpenHoop-Buzz-android.apk` en `SHA256SUMS.txt` van de [releasepagina](https://github.com/DarioDML/OpenHoop/releases) op een computer. Vergelijk de uitvoer van `sha256sum OpenHoop-Buzz-android.apk` (op Windows: `certutil -hashfile OpenHoop-Buzz-android.apk SHA256`) met de regel in `SHA256SUMS.txt`. Met de opdrachtregel van GitHub bewijst `gh attestation verify OpenHoop-Buzz-android.apk --repo DarioDML/OpenHoop` ook dat het bestand uit deze repository komt.
2. **Installeer de add-on vanaf een computer.** Google's pagina beschrijft de blokkade voor bestanden uit een browser, een berichtenapp of een bestandsbeheerder. Zet USB-foutopsporing aan op de telefoon, sluit hem aan en voer `adb install OpenHoop-Buzz-android.apk` uit met [Google's platform-tools](https://developer.android.com/tools/releases/platform-tools). Zet USB-foutopsporing daarna weer uit. We hebben dit niet kunnen testen op een telefoon waarop de blokkade verschijnt.
3. **Meld het.** Open een [issue](https://github.com/DarioDML/OpenHoop/issues) met je land, telefoonmodel, Android-versie en de precieze melding. Laat persoonlijke gegevens weg: issues zijn openbaar.

## Als Android zegt dat de instelling beperkt is

Vanaf Android 13 kan Android meldingentoegang weigeren aan een app die niet door een winkel is geïnstalleerd. Zo sta je het toe:

1. Probeer **OpenHoop Buzz** één keer aan te zetten, zodat Android zijn melding toont, en sluit die.
2. Tik in OpenHoop op **Open App-info**. Of ga zelf naar **Instellingen → Apps → OpenHoop Buzz**.
3. Tik rechtsboven op de drie puntjes, dan op **Beperkte instellingen toestaan**, en volg de stappen op het scherm.
4. Ga terug naar OpenHoop en tik opnieuw op **Open meldingentoegang**.

## Zonder de add-on

Al de rest van OpenHoop werkt zoals voorheen, ook het alarm van de band zelf, smart wake en de rusttimer.

## Verwijderen

Ga naar **Jij en instellingen → Add-ons → OpenHoop Buzz** en tik op **Verwijder de add-on**, of verwijder hem zoals elke andere app. Android vraagt om een bevestiging. Verwijder je hem vanuit OpenHoop, dan gaat ook het trillen uit. Je keuzes blijven bewaard en komen terug als je de add-on opnieuw installeert. OpenHoop verwijderen haalt de add-on niet weg.
