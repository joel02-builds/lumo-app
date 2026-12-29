/** Abend oder Nacht (18 bis 5 Uhr, Uhr des Geräts)? Nur dann passen Sätze zu Schlaf und Nacht. */
export function isEvening(now = new Date()) {
  const h = now.getHours();
  return h >= 18 || h < 5;
}
