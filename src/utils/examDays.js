/**
 * Tage bis zu einem Termin (Prüfung/Abgabe), gezählt in Kalendertagen der lokalen Zeitzone.
 *
 * Warum eine eigene Funktion: `new Date('2026-12-06')` ist Mitternacht in UTC, nicht lokal. In Berlin
 * (UTC+1) lag das Datum damit eine Stunde „nach“ Mitternacht und Math.ceil machte aus 3 Tagen 4; in
 * Los Angeles (UTC−8) rutschte es auf den Vortag. Deshalb wird „JJJJ-MM-TT“ als lokales Datum gelesen
 * und beide Seiten auf lokale Mitternacht gesetzt. Math.round statt ceil: Tage mit 23 oder 25 Stunden
 * (Zeitumstellung) zählen trotzdem als ein Tag.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseLocalDate(value) {
  if (!value) return null;
  const m = typeof value === 'string' ? value.match(ISO_DATE) : null;
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  d.setHours(0, 0, 0, 0);
  return d;
}

export function daysUntilDate(value, now = new Date()) {
  const target = parseLocalDate(value);
  if (!target) return null;
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return Math.round((target - today) / DAY_MS);
}
