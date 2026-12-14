// Nummer einer NEUEN Karteikarte. Die Nummern des Modells zählen je Aufruf wieder ab "1" und jede Analyse
// ihre Blöcke ab 1 (gemessen am 14.12.2026): `Block-Modellnummer` kollidierte zwischen Fächern und beim
// Wiederholen eines Blocks, die neuen Karten gingen still verloren.
// Alte Karten behalten ihre Nummern – Abgleich und Server-Schutz erkennen sie daran.
// randomUUID fehlt auf älteren Geräten und ohne https; dort reichen Zeit, Zufall und Position.
export function newFlashcardId(blockId, index) {
  const unique = globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${index}`;
  return `${blockId}-${unique}`;
}
