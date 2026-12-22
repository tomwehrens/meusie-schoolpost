## 0.7.5
- Automatisch inloggen bij Parro wacht nu tot Parro echt op het beginscherm staat. Het wachtwoord werd wel geaccepteerd, maar de pagina werd gesloten voordat Parro de inlog had bewaard.
- Geen melding meer in Meusie als Parro even is uitgelogd en de add-on dat zelf kan herstellen. Pas als het drie keer achter elkaar niet lukt, of als het wachtwoord wordt geweigerd, krijg je een melding.

## 0.7.4
- Isy (en Parro) blijven ingelogd na een herstart van de add-on, bijvoorbeeld bij een update. De add-on bewaart nu alle cookies van de scholen zelf, ook die met een einddatum; de browser schreef die niet altijd op tijd weg.

## 0.7.3
- Automatisch inloggen bij Parro herkent nu ook het scherm "Je sessie is verlopen – vul je wachtwoord opnieuw in" van ParnasSys (alleen een wachtwoordveld). Daar bleef hij steken.
- Bij het starten van de browser staat in het logboek hoeveel bewaarde sessiecookies per site zijn teruggezet (geen inhoud), om het uitloggen van Isy na een herstart te kunnen uitzoeken.

## 0.7.2
- Na elke ronde en controle gaan de laatste 40 regels van het logboek naar Meusie (zonder e-mailadressen, zonder wachtwoord), zodat problemen op afstand te zien zijn zonder dat je het logboek hoeft over te typen.
- Het versienummer staat in het logboek bij het opstarten.

## 0.7.1
- Automatisch inloggen bij Parro werkt nu ook als Parro blijft hangen op een verlopen inlog: dan wist de add-on de opgeslagen gegevens van Parro zelf (niet van ParnasSys of Isy) en begint opnieuw, zoals een verse browser. Herkent ook knoppen als "Opnieuw inloggen".
- Lukt het niet, dan staat in het logboek op welke pagina de add-on bleef steken (zonder e-mailadressen).
- Alleen na een geweigerd wachtwoord of een extra code wacht de add-on 12 uur; bij andere fouten probeert hij het bij de volgende controle opnieuw.

## 0.7.0
- Automatisch opnieuw inloggen bij Parro: vul bij Instellingen je Parro-e-mailadres en -wachtwoord in. Logt Parro je uit (dat gebeurt na ongeveer 8 uur), dan logt de add-on vanzelf weer in. Het wachtwoord blijft op de Pi en komt niet in het logboek. Na een mislukte poging pas na 12 uur opnieuw.
- "Parro open laten staan" staat voor nieuwe installaties standaard uit: het hielp niet.

## 0.6.0
- Parro blijft tussen de rondes open staan in de browser, zoals de app op je telefoon. Parro sloot de inlog na ongeveer 8 uur, ook met controles tussendoor; een open pagina kan de inlog zelf vernieuwen. Er wordt tussendoor niets gelezen of doorgestuurd.
- Elk half uur wordt de inlog op de Pi bewaard, zodat een herstart van de add-on hem niet kost.
- Uitzetten kan bij Instellingen (Parro open laten staan).

## 0.5.1
- Nachtcontrole standaard om 21:00, 00:30 en 04:00. Parro bleek de inlog al na 6 à 7 uur zonder bezoek te sluiten; één controle om 00:30 was te laat. Heb je de add-on al, pas dan de tijden aan bij Instellingen (Nachtcontrole); bestaande instellingen veranderen niet vanzelf.

## 0.5.0
- Nachtcontrole om 00:30: de browser opent heel even het beginscherm van Parro en de nieuwspagina van Isy, zodat ze de inlog niet sluiten. De nacht van 17:30 tot 7:15 bleek te lang: na ongeveer 8 tot 12 uur stilte loggen ze je uit. Er wordt dan niets gelezen, niets aangetikt en niets naar Meusie gestuurd; alleen als de inlog al weg blijkt, hoort Meusie dat meteen.
- De tijd is aan te passen of weg te halen bij Instellingen van deze add-on (Nachtcontrole).

## 0.4.1
- Nieuwe knop "Isy-nieuws opnieuw laten lezen": stuurt het nieuws van de afgelopen 14 dagen nog een keer naar Meusie. Vragen die nog openstaan over die berichten worden vervangen; wat al in de agenda of op de takenlijst staat, blijft staan.

## 0.4.0
- Isy erbij (school van Suus): nieuws, chats en oudergesprekken.
  - Nieuws: tekst en bijlagen (pdf en plaatjes, tot 8 MB per bestand) gaan naar Meusie, dat ze leest en voorstelt wat in de agenda of op de takenlijst moet. Andere bestanden (zoals Word) blijven in Isy; Meusie hoort wel dat ze er zijn.
  - Chats: elke chat wordt één keer geopend (staat daarna in Isy op gelezen). Nieuwe berichten van school gaan per chat gebundeld naar Meusie; je eigen berichten niet.
  - Oudergesprekken: als er iets gepland of veranderd is.
  - De eerste keer alleen wat in de afgelopen 7 dagen is geplaatst.
- Nieuwe knop "Inloggen bij Isy" in het Schoolpost-scherm, en een eigen statuslampje voor Isy.

## 0.3.0
- Blijft ingelogd bij Parro, ook als de browser tussen twee rondes dicht is geweest. De inlogsessie (cookies zonder einddatum) wordt bij het sluiten op de Pi bewaard en bij het openen teruggezet. Wachtwoorden worden nog steeds niet bewaard.
- Niet meer onterecht "uitgelogd" als Parro even langs de inlogpagina van ParnasSys gaat om stilletjes opnieuw in te loggen. Alleen bij een echt wachtwoordveld volgt de melding.

## 0.2.0
- Nieuwere browser (Chromium 159 in plaats van 131), en de volledige browser in plaats van de uitgeklede versie. Bedoeld om de chats in Parro te laten laden.

## 0.1.8
- Logboek laat zien hoe Parro zijn opslag in de browser opent als de chats niet laden (alleen technische meldingen).

## 0.1.7
- Als het chatoverzicht niet laadt, staat in het logboek welke verzoeken en foutmeldingen Parro gaf (zonder inhoud). Langer wachten bij de laatste poging.

## 0.1.6
- Chats: na Terug even wachten tot Parro stilstaat, en de klik op Chats zo nodig opnieuw proberen.

## 0.1.5
- Terug naar het beginscherm en de chatlijst met de knop Terug in Parro zelf, in plaats van Parro opnieuw te laden.
- Browser in telefoonformaat, net als de Parro-weergave waarmee is getest.

## 0.1.4
- Niet meer onterecht 'uitgelogd': Parro telt als ingelogd zodra het beginscherm verschijnt, en laadt bij terugkeren echt opnieuw.
- Als Parro niet goed laadt, staat in het logboek bij welke stap.

## 0.1.3
- Chats openen werkt nu met de echte Parro: elke toegestane chat wordt geopend en alle nieuwe berichten gaan naar Meusie. Staat voortaan standaard aan.

## 0.1.2
- Wacht tot Parro het beginscherm en het chatoverzicht echt heeft geladen (een Pi is wat trager).
- Logboek meldt per groep hoeveel berichten er binnenkwamen en hoeveel chats er zijn.

## 0.1.1
- Groepen worden nu herkend aan de knoppen op het Parro-beginscherm.
- Chats: het tabblad Chats wordt geopend om het overzicht te lezen.
- Logboek laat zien welke soorten gegevens langskwamen (alleen veldnamen, geen inhoud).

## 0.1.0
- Eerste versie: Parro-groepsberichten en toegestane chats, inloggen via het scherm in Home Assistant, vaste tijden met speling.
