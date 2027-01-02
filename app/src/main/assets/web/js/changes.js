// Erzeugt aus CHANGELOG.md mit „npm run changes“, nicht von Hand ändern.

/** @type {{version:string, items:string[], server:string[]}[]} */
export const CHANGES = [
  {
    "version": "0.10.0",
    "items": [
      "Töpfchen: Beim Kind einschalten, dann fragen Klein und Groß, wo es landete: Töpfchen, Windel oder daneben. Auch in den Widgets",
      "Dazu eine Auswertung je Tag und auf Wunsch eine Erinnerung, zum Beispiel alle 2 Stunden, nur wenn euer Kind wach ist",
      "Milchvorrat: Beim Abpumpen angeben, ob die Milch in Kühlschrank oder Gefrierer kommt. Die App weiß, was zuerst weg muss",
      "Eine Flasche aus dem Vorrat nimmt die Portion heraus. Bevor Milch zu alt wird, erinnert die App",
      "Neues Widget „Milchvorrat“ mit Menge und Haltbarkeit",
      "Zähne: Gebiss zum Antippen, mit Datum und der üblichen Zeit je Zahn",
      "Meilensteine: vom ersten Lächeln bis zum Laufen, auch eigene. Zähne und Meilensteine stehen unter Gesundheit, Entwicklung",
      "Der Bericht für die Praxis nennt jetzt auch Zähne, Meilensteine und Töpfchen"
    ],
    "server": []
  },
  {
    "version": "0.9.0",
    "items": [
      "Ab dem ersten Geburtstag wird aus „Brei“ „Essen“, mit Frühstück, Mittag, Abend und Snack. Je Kind umstellbar, auch in allen Widgets",
      "Das Auge zeigt überall, was gerade ist: zu, wenn euer Kind schläft, offen, wenn es wach ist. Auch in schon hingelegten Widgets",
      "Behoben: Brei fehlte bei „Mahlzeiten pro Tag“, in der Zeile „Heute“, im Bericht und bei der Erinnerung ans Trinken",
      "Durchschnitte sind jetzt in Auswertung, Bericht und Widget dieselben. Tage ohne Einträge drücken sie nicht mehr",
      "Haben beide Handys denselben Schlaf eingetragen, zählt die gemeinsame Zeit nur noch einmal",
      "Der Export für Excel nennt Mahlzeiten und Angaben auf Deutsch"
    ],
    "server": []
  },
  {
    "version": "0.8.0",
    "items": [
      "Drei neue Widgets: „Zuletzt“ zeigt, wie lange alles her ist, „Tagesverlauf“ alle Einträge zum Blättern, „Woche“ den Schlaf je Tag",
      "Für jede Taste gibt es ein eigenes kleines Widget: Schlaf, Stillen, Flasche, Brei, Klein und Groß",
      "Jedes Widget passt sich jetzt an jede Größe an, egal wie viele Felder du wählst",
      "Größer gezogen kommt erst mehr Inhalt dazu, zum Beispiel letzte Einträge oder die Woche, dann wird alles größer",
      "Kleiner gezogen rücken Abstände und Schrift zusammen, bevor etwas wegfällt. Tasten überlappen nicht mehr",
      "Was ihr schon hingelegt habt, bleibt liegen und in der gewohnten Größe auch so aufgebaut"
    ],
    "server": []
  },
  {
    "version": "0.7.0",
    "items": [
      "Vier Widgets für den Startbildschirm: Schlaf, Überblick, Tageskreis und Eintragen. Auswahl unter Einstellungen, Widgets",
      "Sie sagen zuerst, was ist und was kommt: „Schläft seit 13:12, Aufwachen etwa 14:10“ oder „Wach seit 14:21, Einschlafen etwa 16:15“",
      "Größe frei ziehbar: Mit mehr Platz zeigt ein Widget mehr, statt die Tasten breit zu ziehen",
      "Alle Tasten tragen direkt ein, ohne die App zu öffnen. Auch Stillen mit Seite, Flasche mit Menge und Brei",
      "Vertippt? Die Taste zeigt danach einige Sekunden „Zurück“",
      "Neu geschätzt: wann euer Kind aufwacht, am Tag wie in der Nacht. Steht auch im Tagesverlauf",
      "Ein schon hingelegtes Widget wird von selbst zum neuen Überblick"
    ],
    "server": []
  },
  {
    "version": "0.6.1",
    "items": [
      "Behoben: Der Hinweis „Server nicht erreichbar“ kam und ging, obwohl der Server lief",
      "Kurze Aussetzer im WLAN wiederholt die App jetzt still. Fehlt der Server wirklich, bleibt der Hinweis ruhig stehen und nennt den Grund",
      "Darf Android Erinnerungen verschieben, sagt die App das jetzt auch beim Medikament, mit Taste zum Ändern"
    ],
    "server": []
  },
  {
    "version": "0.6.0",
    "items": [
      "Neuer Bereich „Gesundheit“ mit Medikamenten, Temperatur, Vorsorge und Impfungen",
      "Medikamente: Erinnerung zur Uhrzeit, mit „Gegeben“ direkt in der Benachrichtigung. Hat das andere Handy es schon eingetragen, verschwindet sie",
      "Bei Bedarf gegeben: Die App rechnet mit eurem Abstand und warnt, wenn es zu früh ist",
      "Temperatur mit Verlauf und einem Hinweis, wann es Fieber ist und ihr in der Praxis anrufen solltet",
      "U-Untersuchungen und Impfungen mit Zeitraum, eigenem Termin und Erinnerung am Abend davor",
      "Bericht für die Praxis: ausdrucken oder als PDF sichern, wahlweise 7 bis 90 Tage"
    ],
    "server": []
  },
  {
    "version": "0.5.1",
    "items": [
      "Befehle für den Server beginnen mit dem richtigen Ordner",
      "Auch Server-Updates zeigen vorher und nachher, was sich ändert"
    ],
    "server": [
      "Sagt der App, in welchem Ordner er liegt"
    ]
  },
  {
    "version": "0.5.0",
    "items": [
      "Geschwister auf einen Blick: Wer schläft, wer wird müde? Timer, Erinnerungen und Widget gelten jetzt für alle Kinder",
      "Die App sagt Bescheid, wenn der Abgleich ausfällt oder der Server etwas braucht, mit den passenden Befehlen",
      "Der Abgleich ist verschlüsselt, in einem fremden WLAN kann niemand mitlesen",
      "Verlorenes Handy aussperren oder alte Handys aus der Liste nehmen",
      "Vergessene Timer: Die App fragt nach und hilft, das Ende einzutragen",
      "Ans Trinken erinnern: nachts auf Wunsch still, bei Geschwistern je Kind einstellbar",
      "Die Auswertung bleibt auch nach Jahren schnell"
    ],
    "server": [
      "Spricht verschlüsselt mit den Handys",
      "Repariert eine beschädigte Datenbank selbst und holt sich den Rest von den Handys",
      "Verliert nach dem Zurückspielen einer Sicherung keine Einträge mehr",
      "Merkt, wenn der Speicher voll ist, und sagt es der App",
      "Stoppt sofort, hält seine Protokolle klein und läuft mit weniger Rechten"
    ]
  },
  {
    "version": "0.4.1",
    "items": [
      "Alle Ansichten überarbeitet: Nichts liegt mehr übereinander oder unter den Android-Tasten, auch bei großer Schrift",
      "Einstellungen und Updates sind auch ohne angelegtes Kind erreichbar"
    ],
    "server": []
  },
  {
    "version": "0.4.0",
    "items": [
      "Abgleich auch bei geschlossener App, etwa alle 15 Minuten: Timer und Erinnerungen stimmen auf beiden Handys",
      "Zweites Handy per QR-Code verbinden, ohne etwas abzutippen",
      "Automatische Sicherung: jeden Tag eine Datei in einen Ordner deiner Wahl",
      "Abpumpen eintragen, mit Menge, Seite und Auswertung pro Tag",
      "Gewicht, Größe und Kopfumfang eintragen, mit Verlauf",
      "Widget mit Tasten: Schlaf, Klein und Groß direkt vom Startbildschirm eintragen",
      "Bei jedem Eintrag steht, wenn er vom anderen Handy kommt",
      "Hinweis, wenn Android die App im Hintergrund ausbremst"
    ],
    "server": [
      "Einladungsseite für den QR-Code",
      "Sichert seine Datenbank jeden Tag"
    ]
  },
  {
    "version": "0.3.0",
    "items": [
      "Zwei Handys: Ändert ihr denselben Eintrag, führt die App beide Stände zusammen und fragt nur nach, wenn sie sich widersprechen",
      "Doppelt eingetragene Windeln, Mahlzeiten und Schlafzeiten werden erkannt und mit einem Tipp zusammengelegt",
      "Dasselbe Kind auf beiden Handys angelegt? Die App legt es zusammen, alle Einträge bleiben",
      "Das zweite Handy verbindet sich direkt beim ersten Start",
      "Alle verbundenen Handys mit Version und letztem Abgleich auf einen Blick",
      "Einstellungen neu geordnet: vier Bereiche, der aktuelle Stand steht direkt dabei",
      "Bei jedem Update steht kurz da, was neu ist"
    ],
    "server": [
      "Erkennt, wenn zwei Handys denselben Eintrag verschieden geändert haben"
    ]
  },
  {
    "version": "0.2.1",
    "items": [
      "Android fragt jetzt vor jedem Update nach, bevor es installiert wird"
    ],
    "server": []
  },
  {
    "version": "0.2.0",
    "items": [
      "Die App heißt jetzt schlummr",
      "Neue Startseite: der Tag als Kreis, mit Schlaf im Ring und farbigen Symbolen für Trinken und Windeln außen herum",
      "Einschlafen und Aufwachen mit einer Taste in der Mitte des Kreises",
      "Fünf farbige Schnelltasten, Windeln sind mit einem Tipp eingetragen",
      "Letzter Eintrag bleibt sichtbar und lässt sich direkt korrigieren: Zeit, Menge, Seite, klein oder groß",
      "Uhrzeiten mit Drehrädern und Tasten für 5 Minuten früher oder später",
      "Zwei Farbwelten je Kind: Tiefviolett und Pflaume, hell und dunkel",
      "Updates direkt in der App, mit Prüfsumme und Signaturprüfung"
    ],
    "server": []
  },
  {
    "version": "0.1.0",
    "items": [
      "Erste Fassung unter dem Arbeitstitel lulltide: Schlaf, Stillen, Flasche, Brei und Windeln, Vorhersage nach Wochenalter, Auswertung, Rotlicht, Abgleich zweier Handys"
    ],
    "server": []
  }
];
