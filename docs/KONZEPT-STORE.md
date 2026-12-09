# KONZEPT – Lumo in den App Stores (Draft, nur Dokument)

Stand: 2026-12-06. Kein Rechtsrat; alles, was Recht berührt, ist als „rechtlich zu prüfen, keine Rechtsberatung“ markiert.
Nichts davon ist umgesetzt oder beschlossen.

**Lesehinweis.** Jede Aussage trägt eine Einstufung:

| Einstufung | Bedeutung |
|---|---|
| **belegt** | Primärquelle am angegebenen Tag selbst gelesen, oder Code in diesem Repository gelesen (Datei genannt) |
| **vermutet** | Schlussfolgerung oder Erfahrungswert, nicht in einer Primärquelle gelesen |
| **nicht geprüft** | Nicht untersucht; Prüfauftrag |

## Quellen (alle am 2026-12-06 abgerufen)

| Kürzel | Quelle | Stand der Seite |
|---|---|---|
| A1 | Apple, App Review Guidelines: <https://developer.apple.com/app-store/review/guidelines/> | „Last Updated: October 16, 2026“ |
| A2 | Apple, 5.1.1(v) Account deletion: <https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion> (Weiterleitung von /support/offering-account-deletion-in-your-app/) | ohne Datum |
| A3 | Apple, App privacy details: <https://developer.apple.com/app-store/app-privacy-details/> | ohne Datum |
| A4 | Apple Developer Program, Membership Details: <https://developer.apple.com/programs/whats-included/> | ohne Datum |
| A5 | Apple Developer Program, Enroll: <https://developer.apple.com/programs/enroll/> | ohne Datum |
| G1 | Google Play Console-Hilfe, Erste Schritte (deutsch): <https://support.google.com/googleplay/android-developer/answer/6112435> | ohne Datum |
| G2 | Google Play, App-Testanforderungen für neue private Konten: <https://support.google.com/googleplay/android-developer/answer/14151465> | ohne Datum |
| G3 | Google Play, Account-Löschung: <https://support.google.com/googleplay/android-developer/answer/13327111> | ohne Datum |
| G4 | Google Play, AI-Generated Content: <https://support.google.com/googleplay/android-developer/answer/13985936> | ohne Datum |
| G5 | Google Play, Target-API-Anforderungen: <https://support.google.com/googleplay/android-developer/answer/11926878> | Hinweis „Starting August 31, 2026“ |
| G6 | Google Play, Data safety: <https://support.google.com/googleplay/android-developer/answer/10787469> | ohne Datum |
| C1 | Capacitor-Doku (v9), Storage: <https://capacitorjs.com/docs/guides/storage> | v9 |
| C2 | Capacitor-Doku (v9), Environment Setup: <https://capacitorjs.com/docs/getting-started/environment-setup> | v9 |

## Kurzfassung

| # | Aussage | Einstufung |
|---|---|---|
| 1 | Der machbare Weg ist ein Capacitor-Wrapper um die bestehende App. Er braucht Code-Änderungen an der API-Adresse, am Cookie, am Speicher und an der Spracheingabe. | belegt (Code), Umfang vermutet |
| 2 | Das größte Store-Risiko bei Apple ist Richtlinie 4.2 („mehr als eine umgepackte Website“). Dagegen helfen echte native Funktionen und lokaler Betrieb. | belegt (Text), Wirkung vermutet |
| 3 | **Apple 5.1.2(i) verlangt, die Weitergabe personenbezogener Daten an Dritte „einschließlich Dritt-KI“ offenzulegen und vorher ausdrücklich Erlaubnis einzuholen.** Lumo schickt Inhalte an Anthropic; heute gibt es dafür keinen eigenen Einwilligungsschritt. | belegt (Text und Code); rechtlich zu prüfen |
| 4 | Konten sind nicht Pflicht. Lumo hat keine Konten. Sobald es welche gibt, ist die Löschung im Konto Pflicht (Apple und Google). Sign in with Apple ist nur nötig, wenn man Google-/Facebook-Login anbietet. | belegt |
| 5 | Kosten: Apple 99 USD pro Jahr, Google 25 USD einmalig. iOS-Builds brauchen einen Mac. Neue private Google-Konten brauchen 12 Tester über 14 Tage. | belegt |
| 6 | Die lokalen Daten (IndexedDB, localStorage) sind im Wrapper nach Capacitor-Doku vom Betriebssystem löschbar. | belegt (C1) |

## 1. Wrapper-Weg (Capacitor)

**Idee.** Die gebaute PWA (`dist/`) wird in eine native Hülle gepackt (Capacitor, WebView). Es gibt dann ein iOS- und ein Android-Projekt. Die React-App bleibt, `src/` ändert sich nur an den Stellen unten.

| Thema | Befund | Einstufung |
|---|---|---|
| Voraussetzungen Capacitor 9 | Node 24 oder höher; für iOS ein Mac mit Xcode 27 oder neuer; für Android Android Studio (C2). Lumo pinnt Node 22 (`package.json`, `engines`). | belegt |
| iOS-Build auf Windows | Der Eigentümer arbeitet auf Windows. iOS-Builds brauchen macOS; die Doku nennt Cloud-Builds als Möglichkeit (C2). Anbieter, Preise und Verfügbarkeit habe ich nicht geprüft. | belegt (Mac nötig); Anbieter nicht geprüft |
| API-Adresse | Der Client ruft **relative** Adressen auf (`fetch('/api/…')`, `src/api/lumo.js:25`, `src/utils/keepAlive.js:6`). In einer gebündelten App gibt es unter dieser Herkunft keinen Server. Es braucht eine konfigurierbare Basis-URL. | belegt (Code) |
| Cookie `lumo_uid` | `sameSite: 'strict'`, `secure`, httpOnly (`server/index.js:331`). Aus einer App-Herkunft (z. B. `capacitor://localhost`) zur API wäre das eine Fremdherkunft: Das Cookie würde nicht gesendet. Es braucht ein Token im Header statt des Cookies, oder die App lädt die Seite vom eigenen Server (nächste Zeile). | belegt (Code); Verhalten im WebView vermutet |
| CORS und CSP | `ALLOWED_ORIGINS` (`server/index.js`, `app.use('/api', cors(...))`) lässt nur die Web-Herkunft zu; `connect-src` ist ebenfalls eng. Für den Wrapper müssten genau die App-Herkünfte ergänzt werden (Regel in CLAUDE.md: nur exakt benennen, nicht lockern). | belegt (Code); konkrete Herkünfte nicht geprüft |
| Variante „App lädt die Live-Seite“ (`server.url`) | Geringster Aufwand, aber das ist das „bloße Website“-Risiko (Abschnitt 2). Ob die Doku das für Produktion abrät, habe ich nicht gelesen. | nicht geprüft |
| Service Worker | Die App registriert einen Service Worker (`registerType: 'prompt'`). Ob er in iOS-WebViews läuft, habe ich nicht geprüft. Im Wrapper ersetzt das gebündelte Paket seinen Hauptzweck (Offline-Hülle). | nicht geprüft |
| Spracheingabe | `src/hooks/useSpeechInput.js` nutzt die Web Speech API des Browsers. Ob die in iOS-/Android-WebViews vorhanden ist, habe ich nicht geprüft; vermutlich ist ein natives Plugin nötig. | nicht geprüft / vermutet |
| Installations-Banner, Update-Banner | Beides gehört in den Stores nicht in die App (Store verwaltet Installation und Updates). Müsste im Wrapper ausgeblendet werden. | vermutet |

## 2. Apples Mindestfunktionalität (4.2)

| Aussage | Einstufung |
|---|---|
| Wortlaut 4.2: Die App soll „features, content, and UI“ bieten, die sie „beyond a repackaged website“ heben; sonst gehört sie nicht in den App Store (A1). | belegt |
| Lumo ist keine Sammlung von Links oder Werbung (4.2.2), sondern hat Lernlogik (Karten, Bewertung, FSRS, Lernzettel, Streak). Das spricht für „Nutzen“. | belegt (Code), Bewertung durch Apple vermutet |
| Was das Risiko senkt (Vorschläge): lokaler Betrieb ohne Netz für die Karteikarten-Wiederholung (sie braucht keine KI; ob sie offline wirklich vollständig läuft, habe ich nicht geprüft), native Benachrichtigungen für fällige Karten, Teilen/Export über Systemdialog, Widget oder Siri-Kürzel. Jede dieser Zusagen ist ein eigener Aufwand. | vermutet |
| 4.2.6 (Vorlagen-Apps) trifft Lumo nicht: Es ist keine kommerzielle Vorlage. | belegt (Text) |
| 2.5.2: Die App darf keinen Code nachladen, der Funktionen ändert (A1). Eine App, die ihre Oberfläche allein vom Server lädt, berührt das. Gebündelter Betrieb vermeidet das. | belegt (Text), Auslegung vermutet |

## 3. Konten statt Cookie `lumo_uid`

**Ist-Zustand (belegt, Code).** Anonyme Sitzung: zufälliger Token im httpOnly-Cookie, auf dem Server nur als SHA-256-Hash (`server/db.js`, `createSession`). Kein Konto, keine E-Mail, kein Passwort. Die Sitzung entsteht nur nach Zustimmung (nur auf `/api/state*`). „Serverdaten löschen“ gibt es in den Einstellungen.

| Frage | Befund | Einstufung |
|---|---|---|
| Pflicht, ein Konto anzubieten? | Nein. Apple: Wenn die App keine nennenswerten kontobasierten Funktionen hat, soll man sie ohne Login nutzen können (5.1.1(v), A1). | belegt |
| Sign in with Apple Pflicht? | Nur wenn die App Drittanbieter-Login (Facebook, Google, X, LinkedIn, Amazon, WeChat) für das Hauptkonto anbietet. Nicht nötig bei ausschließlich eigenem Konto-System (4.8, A1). | belegt |
| Konto-Löschung in der App? | Apple: Wenn die App Kontoerstellung unterstützt, muss sie die Löschung in der App anbieten, leicht auffindbar, ganzes Konto samt Daten (A1, A2). Google: Gleiches, plus ein Weblink zur Löschanfrage (G3). Heute greift das nicht, weil es keine Kontoerstellung gibt. | belegt; Anwendbarkeit auf Lumo heute vermutet |
| Datenlöschfragen in Google Play | Gelten für **alle** Entwickler im Data-safety-Formular (G3: „All developers must complete new Data deletion questions“). Antwort heute: Löschung über „Serverdaten löschen“ und „Daten auf diesem Gerät löschen“. | belegt |
| Datenmodell bei Einführung von Konten | Tabelle `users` müsste um eine Identität erweitert werden (neue Migration, nie eine alte ändern, CLAUDE.md). Die bestehenden anonymen Nutzer müssten übernommen werden können (Export und Import gibt es). Sitzungs-Token statt Cookie (siehe Abschnitt 1). | belegt (Code-Regeln), Entwurf vermutet |
| Warum Konten trotzdem sinnvoll sein können | Im Wrapper sind lokale Daten löschbar (Abschnitt 7). Ein Server-Stand ist die Sicherung. Der Server-Sync läuft aber nur nach Zustimmung. | belegt (C1, Code), Folgerung vermutet |

## 4. Datenschutz-Angaben in den Stores

| Thema | Befund | Einstufung |
|---|---|---|
| Apple „App Privacy Details“ | Pflicht für neue Apps und Updates; erfasst auch die Praxis von Drittpartnern, deren Code man einbindet; jederzeit änderbar ohne App-Update (A3). Welche Datentypen Lumo ankreuzen müsste (z. B. „Other User Content“, „User ID“), habe ich nicht Punkt für Punkt geprüft. | belegt (Pflicht); Zuordnung nicht geprüft |
| Apple 5.1.2(i) KI | „You must clearly disclose where personal data will be shared with third parties, including with third-party AI, and obtain explicit permission before doing so.“ (A1) | belegt |
| Einwilligung heute in Lumo | Es gibt eine Zustimmung zum Server-Sync (Cookie-Banner). **Vor dem ersten KI-Aufruf gibt es keinen eigenen Zustimmungsschritt**; auch bei „Nur lokal“ gehen Material und Antworten an Anthropic (Datenschutztext Abschnitt 4 sagt es offen). | belegt (Code und Text) |
| Folge | Ein Einwilligungsschritt vor dem ersten KI-Aufruf (z. B. beim Material-Upload) ist für Apple sehr wahrscheinlich nötig. Ob die bisherige Offenlegung rechtlich genügt: rechtlich zu prüfen, keine Rechtsberatung. | vermutet |
| Google Data safety | Daten, die an einen „Dienstleister“ gehen, der im Auftrag verarbeitet, müssen nicht als „Weitergabe“ gemeldet werden; sie sind aber in der Formularantwort zu berücksichtigen (G6). Ob Anthropic hier als Dienstleister gilt, hängt am Vertrag (offene Frage F006). | belegt (Regel); Einordnung offen, rechtlich zu prüfen |
| Google „ephemeral processing“ | Nur im Speicher und nur für die Dauer der Anfrage verarbeitete Daten gelten als flüchtig und erscheinen nicht im Store-Eintrag, müssen aber im Formular stehen (G6). Lumo speichert Material nicht (`buildSnapshot`); Anthropics Aufbewahrung ist offen (F006). | belegt (Regel); Anwendung offen |
| Datenschutzerklärung verlinken | Apple verlangt einen Link in den Metadaten und in der App (5.1.1(i), A1). Die App hat „Impressum & Datenschutz“ in den Einstellungen; eine öffentliche URL ist für den Store-Eintrag nötig. | belegt (Text); URL nicht geprüft |
| Google KI-Inhalte | Apps mit KI-erzeugten Inhalten brauchen eine **Melde-/Markierfunktion in der App**, ohne die App zu verlassen (G4). Lumos Feedback-Knopf öffnet das Mailprogramm (`mailto:`), also außerhalb der App. | belegt (Text und Code); ob Lumo unter die Richtlinie fällt, vermutet (Lumo ist kein Chatbot im Mittelpunkt) |

## 5. Alter, Spracheingabe, Mikrofon

| Thema | Befund | Einstufung |
|---|---|---|
| Alter | Nutzungsbedingungen Abschnitt 2: mindestens 16 Jahre; unter 18 mit Zustimmung der Erziehungsberechtigten (`LegalScreen.jsx`). Apple 5.1.4 und die Kids-Kategorie gelten für Apps „primarily for kids“ bzw. mit Daten von Minderjährigen: Datenschutzerklärung ist Pflicht (A1). Lumo zielt auf Studierende. | belegt (Text/Code); Einstufung im Fragebogen nicht geprüft |
| Altersfreigabe-Fragebögen (Apple/Google), Families-Richtlinie | Nicht gelesen. | nicht geprüft |
| Mikrofon | Apple: Zugriffe nur, wenn für die Funktion nötig, und mit Einwilligung (5.1.1(ii), (iv), A1). Das Mikrofon ist bei Lumo optional (Knopf). Eine App darf Mikrofonzugriff nicht erzwingen. | belegt (Text) |
| Beschreibung der Zwecke (Info.plist, Android-Manifest) | Notwendige Einträge sind nicht in den gelesenen Quellen geprüft. | nicht geprüft |
| Daten der Spracheingabe | Heute wandelt der Browser den Ton um und kann ihn an seinen Anbieter senden (Datenschutztext „Spracheingabe“). Im Wrapper wäre das eine andere Kette (System-Spracherkennung oder Plugin). Der Text müsste neu geprüft werden. | belegt (Text); neue Kette vermutet |

## 6. Kosten und Fristen

| Posten | Betrag / Frist | Einstufung |
|---|---|---|
| Apple Developer Program | 99 USD pro Mitgliedsjahr (A4) | belegt |
| Apple, Anmeldung als Einzelperson | Apple-Konto mit Zwei-Faktor, volljährig, **rechtlicher Name** (A5). Anmeldung als Organisation braucht eine D-U-N-S-Nummer (A5). Der Name erscheint als Verkäufername (A5 nennt es für Organisationen). | belegt; Anzeige bei Einzelpersonen vermutet |
| Google Play Console | Einmalig 25 USD (G1) | belegt |
| Google, neues privates Konto | Vor der Veröffentlichung: Closed Test mit **mindestens 12 Testern, die 14 Tage am Stück angemeldet sind**; erst danach „Produktion“ (G2). Dazu Identitätsprüfung und Geräteprüfung (G1; Inhalt der Geräteprüfung nicht gelesen). | belegt |
| Google, Zielversion | Ab 2026-08-31 müssen neue Apps und Updates Android 16 (API 36) oder höher als Ziel haben (G5). | belegt |
| Mac oder Cloud-Build für iOS | Nicht geprüft (Preise). | nicht geprüft |
| Laufende Kosten durch den Store | Keine Provisionen, solange die App kostenlos ist. Die 30-%-Provision betrifft digitale Waren (A4). Die Beta ist kostenlos. | belegt (Provision); Lumos Preismodell offen |

## 7. Offline und Speicher

| Aussage | Einstufung |
|---|---|
| Capacitor-Doku: localStorage ist „transient“; das Betriebssystem kann es bei knappem Speicher entziehen. Gleiches gilt für IndexedDB zumindest unter iOS; unter Android lässt sich IndexedDB per „persisted storage“ schützen (C1). | belegt |
| Capacitor empfiehlt für kleine Werte die native Preferences-API und für große Datenmengen SQLite (C1). | belegt |
| Lumo nutzt als Hauptspeicher IndexedDB und localStorage (`src/utils/storage.js`) – also genau das, was die Doku als flüchtig einstuft. | belegt (Code) |
| Wirkung: Lernstand und FSRS-Fälligkeiten könnten im Wrapper verloren gehen. Gegenmittel: SQLite-Plugin oder Preferences für den Kernstand, regelmäßige Sicherung (Konto oder Backup-Erinnerung). Das ändert „Daten, die der Nutzer behalten will“ (Datenmodell). | Folgerung vermutet |
| Bereits vorhanden: „persist“-Anfrage (`requestPersistentStorage`), Backup-Export und -Import, „Daten auf diesem Gerät löschen“. | belegt (Code) |

## 8. Reihenfolge und Aufwand (Schätzungen, nicht belegt)

| Phase | Inhalt | Aufwand | Einstufung |
|---|---|---|---|
| 0 | Entscheidungen: Konten ja/nein, Einwilligung vor KI, Spracheingabe im Wrapper, Rechtsprüfung (Abschnitt 9) | 1 bis 2 Wochen Klärung | vermutet |
| 1 | Capacitor-Projekt, Basis-URL, Header-Token statt Cookie, CORS-Herkünfte, Banner ausblenden | 1 bis 2 Wochen | vermutet |
| 2 | Android zuerst: 25 USD, Windows reicht, Closed Test mit 12 Testern über 14 Tage (die Frist ist der Engpass) | 3 Wochen, davon 2 Wochen Wartezeit | belegt (Frist), Rest vermutet |
| 3 | Speicher: SQLite oder Preferences für den Kernstand, Sicherung | 1 bis 3 Wochen | vermutet |
| 4 | iOS: Mac nötig, 99 USD pro Jahr, Datenschutzangaben, Einwilligung vor KI, Review-Anläufe | 3 bis 6 Wochen | vermutet |
| 5 | Melde-Funktion in der App für KI-Inhalte (Google), ggf. native Funktionen gegen 4.2 | 1 bis 2 Wochen | vermutet |

Warum Android zuerst: Die Hürden sind kleiner (kein Mac, 25 statt 99 USD), und die 14 Tage Testfrist laufen parallel zur Arbeit an iOS. Das ist eine Empfehlung, kein Beleg.

## 9. Offene Fragen für die Rechtsprüfung (rechtlich zu prüfen, keine Rechtsberatung)

| # | Frage |
|---|---|
| 1 | Reicht die Offenlegung der Weitergabe an Anthropic im Datenschutztext, oder braucht es vor dem ersten KI-Aufruf eine ausdrückliche Einwilligung (Apple 5.1.2(i), DSGVO)? |
| 2 | Ist Anthropic Auftragsverarbeiter (Vertrag, Drittlandübermittlung) – Voraussetzung für die Angaben in Googles Data-safety-Formular und Apples Privacy Label (F006). |
| 3 | Spracheingabe im Wrapper: Welche Kette ist es, und was muss im Text stehen (F007)? |
| 4 | Altersgrenze 16 und Zustimmung der Erziehungsberechtigten: Wie ist das in den Store-Fragebögen zu beantworten? Reicht es, wenn Lumo sich an Studierende richtet? |
| 5 | Verkäufername und Impressumspflicht bei Anmeldung als Einzelperson (Name und Anschrift sichtbar?). |
| 6 | Konten: Wenn sie kommen, welche Daten, welche Löschfristen, welche Rechtsgrundlage? |
| 7 | Lokales Löschen und Server-Sitzung (Frage 25 der Entscheidungsliste in PR #82) – gekoppelt oder getrennt? |
