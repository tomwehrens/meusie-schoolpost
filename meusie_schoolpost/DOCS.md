# Meusie Schoolpost

Deze add-on houdt een browser ingelogd bij Parro en Isy en kijkt twee keer per dag (standaard 07:15 en 17:30, met een paar minuten speling) of er nieuwe berichten zijn. Nieuwe berichten gaan naar Meusie, dat er taken, afspraken en een seintje in de briefing van maakt.

Om 21:00, 00:30 en 04:00 doet de add-on ook een korte nachtcontrole: hij opent alleen even het beginscherm van Parro en de nieuwspagina van Isy, zodat ze de inlog niet sluiten na de lange nacht. Parro logt je na zo'n 6 à 7 uur zonder bezoek uit; zo zit er nooit meer dan ongeveer 3,5 uur tussen. Er wordt dan niets gelezen of doorgestuurd. Je kunt de tijd aanpassen of weghalen bij Instellingen (Nachtcontrole).

## Eerste keer instellen

1. Open **Instellingen** van deze add-on en vul de **Gezinscode** en het **Adres van Meusie** in. Die staan in jullie eigen aantekeningen, niet in deze repository.
2. Start de add-on en open **Schoolpost** in de zijbalk van Home Assistant.
3. Kies **Inloggen bij Parro**. Je ziet het inlogscherm van Parro als plaatje. Klik op een invulveld, typ in het vak eronder en druk op **Versturen**. Gebruik **Enter** om in te loggen.
4. Kies **Klaar met inloggen**. De add-on kijkt meteen of het gelukt is.
5. Voor Isy: zet bij **Instellingen** **Isy gebruiken** aan en vul het **Adres van Isy** in (bijvoorbeeld `https://bsdeschatgraver.isy-school.nl`). Start de add-on opnieuw, kies **Inloggen bij Isy** en log op dezelfde manier in.

## Wat wel en niet naar Meusie gaat

- Berichten in de groepen en schoolbrede berichten van de afgelopen drie weken.
- Alleen chats waarvan de naam een woord uit **Toegestane chats** bevat (standaard: Kindgesprek). Alle andere chats, zoals die met zorg of therapie, blijven op de Pi en worden niet doorgestuurd.
- Je eigen berichten in chats worden overgeslagen.
- Je wachtwoord wordt niet bewaard, tenzij je zelf automatisch inloggen voor Parro aanzet (zie hieronder). Verder staat alleen de ingelogde sessie in de map van deze add-on.
- **Automatisch inloggen bij Parro:** Parro sluit de inlog na ongeveer 8 uur. Vul je bij Instellingen je Parro-e-mailadres en -wachtwoord in, dan logt de add-on vanzelf opnieuw in als Parro je heeft uitgelogd. Het wachtwoord blijft op de Pi, gaat alleen naar het inlogscherm van ParnasSys en komt nooit in het logboek of bij Meusie. Let op: het staat ook in back-ups van Home Assistant. Lukt inloggen niet (bijvoorbeeld een verkeerd wachtwoord), dan probeert de add-on het pas na 12 uur opnieuw, zodat je account niet geblokkeerd raakt. Dit werkt alleen met een gewoon ParnasSys-account (e-mailadres en wachtwoord), niet via Microsoft of Google.
- Parro blijft tussen de rondes open staan in de browser (zoals de app op je telefoon), zodat Parro de inlog zelf kan vernieuwen. Er wordt dan niets gelezen; dat gebeurt alleen op de vaste tijden. Uitzetten kan bij Instellingen (Parro open laten staan).

## Isy

- **Nieuws**: de tekst en de bijlagen. Pdf's en plaatjes (tot 8 MB per bestand) gaan mee naar Meusie, dat ze leest en voorstelt wat in de agenda of op de takenlijst moet. Andere bestanden, zoals Word, blijven in Isy; Meusie hoort wel dat ze er zijn.
- **Chats**: alle chats worden geopend; nieuwe berichten van school gaan per chat gebundeld naar Meusie. Je eigen berichten niet.
- **Oudergesprekken**: alleen als er iets gepland of veranderd is.
- De eerste keer alleen wat in de afgelopen 7 dagen is geplaatst.

## Gelezen of niet

Groepsberichten en de toegestane chats worden geopend, zodat alle nieuwe berichten in Meusie komen. Ze staan daarna in Parro op gelezen (alleen voor het account waarmee je hier inlogt). Zet **Chats openen** uit als je chats liever zelf als ongelezen ziet; dan krijgt Meusie alleen het laatste bericht uit het overzicht.

Bij Isy worden alle chats geopend; ze staan daarna in Isy op gelezen.

## Als Parro of Isy je uitlogt

Meusie laat dan bij Koppelingen weten dat Schoolpost niet meer kan kijken. Log opnieuw in via het Schoolpost-scherm.
