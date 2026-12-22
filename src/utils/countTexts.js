// Zählsätze mit Einzahl („1 Block“, nicht „1 Blöcke“). Eigene Datei, damit sie auch dort prüfbar sind,
// wo die Ansicht erst durch Klicks entsteht.
export const plural = (n, one, many) => (n === 1 ? one : many);

/** „2 von 5 Blöcken“ / „1 von 1 Block“ – die Form richtet sich nach der Gesamtzahl. */
export const blocksOf = (done, total) => `${done} von ${total} ${plural(total, 'Block', 'Blöcken')}`;

export const dueTomorrowText = (n) => `${n} ${plural(n, 'Karte ist', 'Karten sind')} morgen wieder fällig.`;
export const dueTodayText = (n) => `${n} ${plural(n, 'Karte ist', 'Karten sind')} heute nochmal dran.`;
