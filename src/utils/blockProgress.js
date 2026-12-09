// Gemeinsame Logik für Dashboard und Willkommen-zurück-Screen: ein
// in Bearbeitung befindlicher Block hat Vorrang, sonst der erste noch nicht
// gestartete Block in der empfohlenen Reihenfolge.
// Beschädigte Stände (null-Einträge in blocks, fehlende Listen) dürfen hier nicht abstürzen:
// Dashboard und Willkommen-zurück rufen das beim Start auf.
export function getRecommendedBlock(blocks, recommendedOrder) {
  const list = Array.isArray(blocks) ? blocks.filter(Boolean) : [];
  const inProgress = list.find((b) => b.status === 'in-progress');
  if (inProgress) return inProgress;
  const order = Array.isArray(recommendedOrder) ? recommendedOrder : [];
  return order.map((id) => list.find((b) => b.id === id)).find((b) => b && b.status === 'not-started');
}
