# OpenHoop installeren

OpenHoop staat niet in de Play Store of de App Store. Je installeert de app zelf vanaf de [releasepagina](https://github.com/DarioDML/OpenHoop/releases). Bij elke versie horen deze bestanden:

| Bestand | Voor |
| --- | --- |
| `OpenHoop-android.apk` | Android-telefoons |
| `OpenHoop-Buzz-android.apk` | Optionele add-on om [je telefoon te voelen op de band](phone-buzz.nl.md), voor Android. Je installeert die vanuit OpenHoop, bij Jij en instellingen → Add-ons |
| `OpenHoop-ios-unsigned.ipa` | iPhones |

De app heeft geen account nodig en verstuurt niets. Alles blijft op je telefoon.

Heb je nog geen band, of wil je eerst rondkijken: kies in de app de **demoband**. Die doet alsof er een band verbonden is.

**Installeer de officiële WHOOP-app niet** naast OpenHoop. Die kan de firmware van de band bijwerken, en met recente firmware geeft de band zijn geschiedenis alleen vrij zolang hij een geldig certificaat van WHOOP heeft. Meer daarover staat in [The band](band.md#the-data-lock) (Engels).

## Android

1. Open de releasepagina op je telefoon en download `OpenHoop-android.apk`.
2. Open het bestand. Android vraagt of je browser of bestandsbeheerder apps mag installeren: kies **Toestaan** en ga terug.
3. Tik op **Installeren**.
4. Bij een nieuwere versie doe je hetzelfde. Je gegevens blijven bewaard.

Zegt Play Protect dat de app onbekend is: kies **Toch installeren**. Dat komt omdat de app niet via de Play Store komt.

## iPhone

Apple laat apps van buiten de App Store alleen toe als ze ondertekend zijn. Het `.ipa`-bestand is niet ondertekend: dat doe je zelf, gratis, met je eigen Apple ID. Daarvoor heb je eenmalig een computer nodig (Windows, Mac of Linux).

Er zijn drie manieren. We raden SideStore aan; dat is ook de manier die op een echte iPhone gevolgd is.

### Met SideStore (aangeraden)

SideStore ondertekent en vernieuwt apps op de iPhone zelf. Je hebt één keer een computer nodig, ongeveer 20 minuten, om SideStore op de iPhone te zetten. Daarna gebeurt installeren, vernieuwen en bijwerken allemaal op de iPhone, en nieuwe versies van OpenHoop verschijnen in SideStore met een knop **Update**.

**Wat je nodig hebt**

- De iPhone, met een toegangscode, op iOS 16.4 of nieuwer, en op wifi. Ondertekenen lukt niet via mobiele data.
- De Apple ID van wie de iPhone gaat gebruiken, met het wachtwoord. De tweestapscode verschijnt op de iPhone.
- Een computer en een datakabel. Op Windows heb je ook iTunes nodig, de 64-bitversie van apple.com; geeft die problemen, dan iTunes of Apple Devices uit de Microsoft Store. Je opent het nooit: het brengt alleen de USB-stuurprogramma's van Apple mee. Op Linux heb je in de plaats `usbmuxd` nodig.

**1. SideStore op de iPhone zetten (op de computer, één keer)**

1. Installeer iTunes (alleen Windows). Download iloader van [iloader.app](https://iloader.app) en installeer het; neem op Windows het MSI-installatiebestand. Waarschuwt SmartScreen, kies dan **Meer informatie → Toch uitvoeren**.
2. Herstart de computer, zodat de stuurprogramma's van Apple laden.
3. Sluit de iPhone met de kabel aan, ontgrendel hem, tik op **Vertrouw deze computer** en vul de toegangscode in.
4. Open iloader en log in met de Apple ID. Let op hoofdletters. Vul de tweestapscode in die op de iPhone verschijnt.
5. Kies de iPhone en klik op **Install SideStore (Stable)**. Wacht op de melding dat het gelukt is en laat de kabel nog even zitten.

**2. SideStore aanzetten (op de iPhone)**

1. Installeer **LocalDevVPN** uit de App Store.
2. **Instellingen → Algemeen → VPN en apparaatbeheer**: tik op de Apple ID onder **Ontwikkelaarsapp** en daarna op **Vertrouw**.
3. **Instellingen → Privacy en beveiliging → Ontwikkelaarsmodus**: zet aan. De iPhone herstart; tik daarna op **Zet aan** en vul de toegangscode in.
4. Open LocalDevVPN, tik op **Connect** en sta de VPN-configuratie toe. Bovenaan verschijnt **VPN**. Deze VPN blijft op de telefoon: hij verbindt niet met je computer en stuurt je verkeer niet naar een server buiten de iPhone. Hij laat SideStore alleen bij de installatiedienst van de iPhone zelf, alsof er een computer aangesloten is.
5. Open SideStore en log in met dezelfde Apple ID.
6. Ga naar **My Apps** en tik op de teller **7 DAYS** naast SideStore. Vraagt hij een ondertekeningscertificaat in te trekken of te maken, tik dan op **Yes** of **Refresh Now**. De iPhone springt even naar het beginscherm; dat is normaal.
7. Haal de kabel eruit.

**3. OpenHoop installeren**

1. Open SideStore met LocalDevVPN verbonden, ga naar **Sources**, tik op **+**, vul `https://dariodml.github.io/OpenHoop/source.json` in en tik op **Add**.
2. Ga naar **Browse**, open OpenHoop en installeer het.
3. Open OpenHoop, sta Bluetooth toe en koppel je band.

Je kunt ook `OpenHoop-ios-unsigned.ipa` in Safari downloaden en het uit Bestanden kiezen via **My Apps → +**. De bron later toevoegen werkt dan nog steeds: SideStore herkent de app en werkt ze ter plaatse bij.

**4. Automatisch vernieuwen**

De ondertekening is 7 dagen geldig. Een dagelijkse automatisering in Opdrachten vernieuwt ze voor ze afloopt:

1. Open **Opdrachten → Automatisering → + → Tijdstip**. Kies een dagelijks tijdstip waarop de telefoon op wifi zit, bijvoorbeeld 03:00 terwijl hij oplaadt, en kies **Voer direct uit**.
2. Tik op **Nieuwe lege automatisering** en voeg twee acties toe: **Stel VPN in** op **Verbind** en **LocalDevVPN**, en daarna **Refresh All Apps** van SideStore.
3. Tik op **Gereed**. Zet **Meld bij uitvoeren** uit als je geen melding wilt.
4. Open de volgende dag SideStore → **My Apps**. Staan SideStore en OpenHoop weer op **7 DAYS**, dan werkt de automatisering.

**Updates**

Is er een nieuwe versie, verbind dan LocalDevVPN, open SideStore → **My Apps** en trek omlaag om te vernieuwen. Tik op **Update** naast OpenHoop. Je gegevens blijven bewaard. Voor updates heb je de computer niet nodig.

**Als er iets misgaat**

- **iloader ziet de iPhone niet:** probeer een andere kabel of USB-poort, ontgrendel de telefoon, kijk of iTunes hem toont en herstart de computer.
- **Een fout over het "pairing file", of apps worden niet meer vernieuwd:** dat kan na een iOS-update of een reset. Sluit de iPhone aan op de computer, open iloader → **Manage Pairing File** en klik op **Place** naast SideStore. Alleen dan heb je de computer opnieuw nodig.
- **De app is toch verlopen:** verbind LocalDevVPN en tik in SideStore zelf op de dagenteller. Lukt dat niet, zet het pairing file dan opnieuw zoals hierboven.

De bron vermeldt altijd de nieuwste release en precies de toestemmingen die de IPA vraagt. AltStore leest dezelfde bron.

### Met Sideloadly

Het eenvoudigst om mee te beginnen, maar je hebt de computer elke 7 dagen opnieuw nodig.

1. Installeer [Sideloadly](https://sideloadly.io) op je computer. Op Windows heb je ook iTunes en iCloud nodig, in de versie van de Apple-website, niet uit de Microsoft Store.
2. Download `OpenHoop-ios-unsigned.ipa` op je computer.
3. Sluit je iPhone met een kabel aan en tik op de iPhone op **Vertrouw**.
4. Sleep het `.ipa`-bestand in Sideloadly, vul je Apple ID in en klik op **Start**.
5. Op de iPhone: **Instellingen → Algemeen → VPN en apparaatbeheer**, kies je Apple ID en tik op **Vertrouw**.
6. Vanaf iOS 16: **Instellingen → Privacy en beveiliging → Ontwikkelaarsmodus** aanzetten. De iPhone herstart.

### Met AltStore

AltStore kan de app later zelf vernieuwen zonder kabel, zolang je computer met AltServer aan staat in hetzelfde wifinetwerk.

1. Volg de installatie op [altstore.io](https://altstore.io) om AltServer op je computer en AltStore op je iPhone te zetten.
2. Zet `OpenHoop-ios-unsigned.ipa` op je iPhone, bijvoorbeeld via iCloud Drive of AirDrop.
3. Open AltStore, ga naar **My Apps**, tik op **+** en kies het bestand.
4. Zet de Ontwikkelaarsmodus aan zoals hierboven in stap 6.

### Wat je moet weten over een gratis Apple ID

- De ondertekening is **7 dagen** geldig. Daarna start de app niet meer tot je ze opnieuw ondertekent: in Sideloadly door de stappen te herhalen, in AltStore met **Refresh All** of automatisch, in SideStore met de dagelijkse automatisering hierboven. Je gegevens blijven bewaard.
- Je kunt zo maximaal **3 apps** tegelijk installeren. Met SideStore nemen SideStore en OpenHoop er twee van in.
- **Apple Gezondheid** werkt niet met AltStore of SideStore en een gratis Apple ID: die toestemming geeft Apple daar niet. Met een betaald ontwikkelaarsaccount wel. Of Sideloadly ze met een gratis Apple ID meegeeft, is niet getest. De app zegt het als ze ontbreekt; al het andere werkt.
- **Widgets** tellen als een extra app-ID (een gratis Apple ID mag er 10 per 7 dagen maken). Vraagt je programma of het de app-extensies moet behouden, kies dan behouden als je widgets wilt.
- Bij de eerste keer verbinden met de band vraagt iOS om Bluetooth-toegang. Tik op **Sta toe**. Heb je dat geweigerd: **Instellingen → OpenHoop → Bluetooth**. Daarna vraagt iOS om met de band te koppelen: tik op **Koppel**.

## Problemen melden

De iPhone-versie wordt automatisch gebouwd en op gesimuleerde iPhones helemaal doorlopen, met een nagebootste band. De tests op een echte iPhone zijn net begonnen, dus verwacht nog wat ruwe kantjes. Werkt er iets niet, open dan een [issue](https://github.com/DarioDML/OpenHoop/issues) met je iPhone-model, de iOS-versie en wat je zag. Een schermafbeelding helpt.
