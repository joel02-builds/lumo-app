/**
 * Exportiert einen lesbaren Lernfortschritts-Bericht als Text-Datei (.txt).
 *
 * ADHS-Design-Überlegungen:
 * – Einfaches Format (kein PDF-Renderer nötig, läuft 100% offline)
 * – "Teilen"-Variante nutzt Web Share API wenn verfügbar (mobile-nativ)
 * – Klar strukturiert, schnell erfassbar — kein Rausch an Zahlen
 * – Motivationssprache: Effort-Praise (Dweck 1998) statt nur Zahlen
 *
 * Enthält:
 * – Thema & Ziel
 * – Lernfortschritt pro Block (✓ / noch offen)
 * – Streak
 * – Flashcard-Retention (sofern vorhanden)
 * – Generierungsdatum
 */

import { blockStorageWrites, readOtherHalf, replaceProject, unblockStorageWrites, unsavedProject, IMPORT_PENDING_KEY } from './storage.js';
import { parseBackup } from './backupFormat.js';
import { asRestored } from './deletions.js';
import { announceNewState } from './tabSync.js';
import { isActiveTab, markChanged } from './activeTab.js';
import { allNotes, oldBlockNotes } from './notesStorage.js';
import { plural, blocksOf } from './countTexts.js';
// Gespeichert wird `status: 'completed'`; `completed`/`completionCount` und `topic` bleiben als alte Form gültig.
const isDone = (b) => b?.status === 'completed' || Boolean(b?.completed) || (b?.completionCount || 0) > 0;
const GOAL_LABELS = { exam: 'Prüfung bestehen', homework: 'Hausarbeit schreiben', essay: 'Hausarbeit schreiben' };

export function exportProgressReport() {
  try {
    const projectRaw = localStorage.getItem('lumo_project');
    const streakRaw = localStorage.getItem('lumo_streak');
    const project = projectRaw ? JSON.parse(projectRaw) : null;
    const streak = streakRaw ? JSON.parse(streakRaw) : null;

    if (!project) return { success: false, reason: 'Kein Lernprojekt gefunden.' };

    const blocks = (project.blocks || []).filter(Boolean);
    const done = blocks.filter(isDone);
    const topic = project.projectName || project.topic || 'Mein Thema';
    const date = new Date().toLocaleDateString('de-DE', {
      day: 'numeric', month: 'long', year: 'numeric',
    });
    const streakDays = streak?.days || 0;
    const blocksAnalyzedTotal = project.blocksAnalyzedTotal || done.length;

    // Progress-Balken aus Unicode-Zeichen
    const pct = blocks.length > 0 ? Math.round((done.length / blocks.length) * 100) : 0;
    const barFull = Math.round(pct / 10);
    const bar = '█'.repeat(barFull) + '░'.repeat(10 - barFull);

    const lines = [
      '╔══════════════════════════════════════╗',
      '║        Lumo · Lernfortschritt        ║',
      '╚══════════════════════════════════════╝',
      '',
      `📚 Thema:   ${topic}`,
      `🎯 Ziel:    ${GOAL_LABELS[project.goalType] || 'Thema verstehen'}`,
      `📅 Stand:   ${date}`,
      '',
      '──────────────────────────────────────',
      '  FORTSCHRITT',
      '──────────────────────────────────────',
      '',
      `  ${bar}  ${pct}%`,
      `  ${blocksOf(done.length, blocks.length)} abgeschlossen`,
      `  ${blocksAnalyzedTotal} ${plural(blocksAnalyzedTotal, 'Block', 'Blöcke')} insgesamt analysiert`,
      '',
    ];

    if (streakDays > 0) {
      lines.push(`  🔥 Lern-Streak: ${streakDays} ${streakDays === 1 ? 'Tag' : 'Tage'} am Stück`);
      lines.push('');
    }

    if (blocks.length > 0) {
      lines.push('──────────────────────────────────────');
      lines.push('  BLÖCKE');
      lines.push('──────────────────────────────────────');
      lines.push('');
      blocks.forEach(b => {
        const icon = isDone(b) ? '✓' : '○';
        const subject = b.subject ? ` [${b.subject}]` : '';
        lines.push(`  ${icon}  ${b.title || 'Block'}${subject}`);
      });
      lines.push('');
    }

    lines.push('──────────────────────────────────────');
    lines.push('');
    lines.push('  Du hast durchgehalten. Das zählt.');
    lines.push('');
    lines.push(`  Erstellt mit Lumo · lumo-app.de`);
    lines.push('');

    const text = lines.join('\n');
    const fileName = `lumo-fortschritt-${new Date().toLocaleDateString('de-DE').replace(/\./g, '-')}.txt`;

    // Web Share API für mobile-natives Teilen (ADHS: niedrige Hürde zum Teilen)
    if (navigator.share) {
      navigator.share({
        title: `Mein Lernfortschritt: ${topic}`,
        text,
        // Kein `files` — maximale Kompatibilität
      }).catch(() => {
        // Fallback: Download
        _downloadText(text, fileName);
      });
      return { success: true, shared: true };
    }

    _downloadText(text, fileName);
    return { success: true, shared: false };
  } catch {
    return { success: false, reason: 'Export fehlgeschlagen.' };
  }
}

function _downloadText(text, fileName) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportProject() {
  try {
    // Ist localStorage voll, steht dort noch ein älterer Stand
    const project = unsavedProject() ?? JSON.parse(localStorage.getItem('lumo_project'));
    return downloadBackup(project);
  } catch {
    return false;
  }
}

/**
 * Backup-Datei im Format von exportProject, aber mit einem übergebenen Projektstand (z. B. dem Stand im
 * Arbeitsspeicher, wenn localStorage gerade nicht schreibbar ist). Streak und Notizen: soweit lesbar.
 */
export function downloadBackup(project) {
  try {
    let streak = null;
    let notes = {};
    try {
      notes = allNotes();
      const rawStreak = localStorage.getItem('lumo_streak');
      streak = rawStreak ? JSON.parse(rawStreak) : null;
    } catch { /* Speicher gesperrt: Projekt trotzdem sichern */ }
    const exportData = {
      version: '1.0',
      exportedAt: new Date().toISOString(),
      project: project ?? null,
      streak,
      notes,
    };
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lumo-backup-${new Date().toLocaleDateString('de-DE').replace(/\./g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}

/**
 * Was nach dem Sichern dasteht. Fehlt in der Datei vielleicht etwas, muss man das wissen, bevor man alles löscht oder ersetzt.
 * „Neu laden“ rät Lumo nur, wenn der Stand dieser Seite gespeichert ist. Sonst wäre er danach weg.
 */
export function backupText(complete) {
  if (complete) return 'Backup gespeichert.';
  const half = 'Backup gespeichert. Lumo konnte gerade nicht alles auf diesem Gerät lesen.';
  return unsavedProject() ? half : `${half} Fehlt dir etwas, lade Lumo neu und sichere noch einmal.`;
}

/** Backup über einen Knopf: erst zusammenholen, was auf diesem Gerät steht, dann sichern. Gibt den Text für die Anzeige zurück. */
export async function saveBackup(save = exportProject) {
  const complete = await readOtherHalf();
  return save() ? backupText(complete) : 'Das Backup ließ sich gerade nicht speichern. Versuch es gleich nochmal.';
}

/**
 * Mehrere Einträge in localStorage schreiben, ganz oder gar nicht: Ist der Speicher voll, gilt wieder, was vorher da stand.
 * Rückwärts zurückgesetzt passt immer, denn jeder Zwischenstand war schon einmal da.
 */
function writeAll(entries) {
  const before = [];
  const undo = () => { for (const [key, value] of before.reverse()) if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); };
  try {
    for (const [key, value] of entries) { before.push([key, localStorage.getItem(key)]); localStorage.setItem(key, value); }
  } catch (err) { undo(); throw err; }
  return undo;
}

function readProject() {
  try { return JSON.parse(localStorage.getItem('lumo_project')); } catch { return null; }
}

export function importProject(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        let data;
        try { data = JSON.parse(e.target.result); } catch { throw new Error('Datei konnte nicht gelesen werden.'); }
        // Beide Formate (v1 aus den Einstellungen, v2 aus der Speicher-Warnung), Form geprüft, bevor
        // irgendetwas geschrieben wird (src/utils/backupFormat.js). Fehlertexte sind ruhig und deutsch.
        let backup;
        try { backup = parseBackup(data); } catch (err) { reject(err); return; }
        // Solange die Dateiauswahl offen war, kann ein anderer Tab übernommen haben. Der hat jetzt den gültigen Stand.
        if (!isActiveTab()) { reject(new Error('Lumo ist gerade in einem anderen Tab offen. Es wurde nichts verändert.')); return; }
        // Bis zum Neuladen schreibt die App nichts mehr: Sonst ersetzte z. B. eine späte KI-Antwort das Backup durch den
        // Stand von vorher.
        blockStorageWrites();
        // Zuerst alles, was neben dem Stand liegt: Passt es nicht mehr in den Speicher, bleibt auch der Stand, wie er war.
        const { lumo_notes: oldNotes, ...notes } = backup.notes; // nur geprüfte Schlüssel (backupFormat.js)
        const undo = writeAll([
          // Als neuesten Stand markieren: Der Start übernimmt dann weder IDB- noch Server-Stand.
          [IMPORT_PENDING_KEY, String(Date.now())],
          ...(backup.streak ? [['lumo_streak', JSON.stringify(backup.streak)]] : []),
          ...Object.entries(notes),
          ...(oldNotes ? [['lumo_notes', JSON.stringify({ ...oldBlockNotes(), ...JSON.parse(oldNotes) })]] : []),
        ]);
        try {
          // In localStorage und IndexedDB (primärer Speicher). Was bis jetzt gelöscht wurde, gilt für das Backup nicht.
          await replaceProject(asRestored(backup.project, unsavedProject() ?? readProject()));
        } catch (err) { undo(); throw err; }
        announceNewState();
        markChanged();
        resolve(true);
      } catch {
        unblockStorageWrites();
        reject(new Error('Datei konnte nicht gelesen werden.'));
      }
    };
    reader.onerror = () => reject(new Error('Fehler beim Lesen der Datei.'));
    reader.readAsText(file);
  });
}
