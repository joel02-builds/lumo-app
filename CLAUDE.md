# Lumo – working guide for AI models

Read this fully before touching anything. It was written from a complete read of the code at commit `df3139f` (2026-11-09) and checked by running the build, the tests and the app on 2026-11-13. If the code and this file disagree, the code wins: fix this file in the same change.

## 1. What this project is

Lumo is a German-language AI study companion for students with ADHD ("KI-Lernbegleiter für neurodivergente Studierende"). The user uploads study material (pasted text, TXT, PDF). Lumo splits it into learning blocks, teaches each block with short cards, makes the user explain things in their own words, grades the explanation, and schedules flashcards for later review.

Every product decision is ADHD-driven: one clear next step, no shame, no pressure, no red, short text, a warm mascot. Comments in the code often cite the research behind a decision. Treat those decisions as requirements, not decoration.

It is a beta product with real users. The owner is a solo founder, not a full-time engineer. Explain things in plain language.

## 2. How it is built

| Layer | Tech | Where |
|---|---|---|
| Frontend | React 18 SPA, plain JavaScript (JSX), Vite 8, PWA via `vite-plugin-pwa` | `src/` |
| Backend | Node 22, Express 5, ES modules | `server/` |
| AI | `@anthropic-ai/sdk`, model constant `MODEL` in `server/index.js`, streaming + JSON-schema structured output | `server/index.js`, `server/prompts.js` |
| Database | SQLite via `better-sqlite3`, one JSON blob of app state per anonymous user | `server/db.js` |
| Spaced repetition | FSRS-6 via `ts-fsrs` | `src/utils/fsrs.js` |
| Tests | Node's built-in `node:test` (no Jest, no Vitest) | `tests/`, `server/db.test.js`, `src/utils/fsrs.test.js` |
| CI | GitHub Actions on every push: `npm ci` → `npm test` → `npm run build` → server smoke test | `.github/workflows/ci.yml` |

There is **no TypeScript, no router, no state library, no CSS framework, no component library, no linter config**. Do not add any of them unless asked.

**Dev:** two processes. Vite on port 5173 serves the frontend and proxies `/api` to Express on port 3001.
**Production:** one process. Express serves `/api/*` and the built `dist/` from the same origin.

### Data flow

1. `src/App.jsx` holds all global state in one `useReducer` (`src/state/appReducer.js`). The current screen is `state.screen`. There are no URLs.
2. Screens call the backend only through `src/api/lumo.js` (`lumoApi.*`). Every call is a POST that returns `{ data }`.
3. Each backend route validates the body (`server/validation.js`), calls `askLumo()` with a system prompt and a JSON schema from `server/prompts.js`, and returns the parsed JSON.
4. State is saved in three layers, local first:
   - `localStorage` key `lumo_project`: written synchronously on every change.
   - IndexedDB (`lumo_db` / `lumo_v2`): written 300 ms debounced, but at once while localStorage is full (there is no other copy then, `tests/data-safety.test.js` DS-09). Primary store.
   - `lumo_idb_behind` (localStorage, `storage.js`): set while the last localStorage write has not reached IndexedDB yet. If it is set at the next start, localStorage wins over IndexedDB, so something deleted just before a reload does not come back. It is only set once IndexedDB was read, never when localStorage is full, and a state without value never wins. Without the marker (old data) everything works as before.
   - `lumo_idb_unread` (localStorage, `storage.js`): set when IndexedDB could not be read at the start (three tries), or did not answer at all within 4 s (`IDB_WAIT_MS`: every read and write has this limit, because a hanging IndexedDB would otherwise block the app or a backup import forever). That page works on localStorage and does **not** write IndexedDB (until localStorage is full, see the next item), because a newer state may lie there; the next start that can read it joins both (`src/utils/joinStores.js`). If localStorage is full, the state in IndexedDB carries `_newerThanLs: true` and wins at the next start without a comparison (`HYDRATE_FROM_STORAGE`). All of this exists only on the device (`tests/load-path.test.js` LP-06, LP-07, LP-09).
   - Ratings when both stores failed one after the other (localStorage full, then IndexedDB unreadable): `mergeStates` alone keeps only the further copy of a card, so one of two ratings was lost. The reducer therefore notes every rating of this page in `ratingLog` (memory only), `noteRatings()` writes those IndexedDB does not know yet into `lumo_idb_unread` (a JSON list, the "book", max. 1,000 entries), and `joinStores` replays them on the card from IndexedDB. Every rating has an identity (`tapOf` in `joinStores.js`): a tap in a card round is round + card, a repeated flashcard is time + card. Each counts once, however many tabs or halves contain it; the state in IndexedDB lists the ones it already contains in `_counted` (while localStorage may hold something older). When localStorage is too full for the state, the small book often still fits: each entry carries `reps` (repetitions before the tap), and `loadProjectSync()` adds what the state lacks (`withBook`, F47); importing a backup empties the book. A new way to rate a card must add to `ratingLog` with `reps` (`UPDATE_FLASHCARD` with `quality`, `rateCards`). Tests: LP-10, start values from 4,000,001 on. "Unreadable at the start" is often only a hiccup: as soon as localStorage can no longer take everything the next start needs (state, flag or book; `missesHere()`), the page asks IndexedDB again (`askAgain`), and from then on every save writes both halves joined (`joinOther`, always computed from the state that was there first, so nothing counts twice). `unsavedProject()` returns the joined state for backups (LP-11). Every backup button goes through `saveBackup()` (`projectExport.js`; the banner without IndexedDB through `exportAllData`): it asks IndexedDB once more (`readOtherHalf()`), and if it still cannot be read, `backupText()` says that something may be missing. It advises a reload only if this page's state is saved (DS-10). If both stores fail at the same time, nothing can be saved: `StorageBlockedNotice.jsx` says so, the save effect in `App.jsx` tries again every 5 s (`SAVE_RETRY_MS`, only while its snapshot is still the newest), and the notice goes away once it worked (DS-08).
   - IndexedDB may answer when a session is already running. If another subject is active in the loaded state, the session stays in its own (`stayInSubject` in `appReducer.js`, LP-07). If a new subject is just being made (form or running analysis), that goes on unchanged and the loaded open subject moves into the list (`stayInForm`, LP-13); otherwise the AI answer would land on the old subject.
   - What the start takes over from IndexedDB (`readNewest` in `storage.js`): **nothing** if both stores are equal (the normal case), if IndexedDB is empty or if it cannot be read, because the page already started with localStorage. If they differ and no marker says which one is newer (data of an older app version, or the page closed before IndexedDB answered), the state with more `sessionsTotal` counts as a whole (it only rises, and what was deleted there stays deleted); with the same number both are joined (LP-12). If a block is completed in both, the result from localStorage counts whatever the dates say, as long as the state fitted there (`fitsHere`: under 2 million characters with all other keys), because every app version saved there first. If localStorage was full, IndexedDB lists every block result that existed until then (`_doneSeen`, device only): only a result missing there is the newer one (`newerHere`). Not just what lay in localStorage: the server may have brought an older one since. Subjects made on this page before the answer are kept (`addedSince`).
   - A saved state counts as empty only if `hasSavedValue()` (`src/utils/progress.js`) finds no blocks, subjects, flashcards, counters or deletion marks. Cards without `projectId` survive deleting the last subject; the user then sees the onboarding. Tests go through the real load path: `tests/load-path.test.js`. `withCleanLists()` (`appReducer.js`) drops empty or non-object entries from `blocks`, `projects` and `flashcards` whenever a saved state is taken over (one `null` used to lock the user out for good), also from `subjectHistory`, and gives a subject without `blocks` an empty list; healthy data stays the same object (`tests/broken-lists.test.js`).
   - Server SQLite via `POST /api/state`: 2 s debounced, **only if** `localStorage.lumo_cookie_consent === 'accepted'`, and only **after** the first `GET /api/state` was evaluated (`src/utils/syncController.js`, `tests/sync-guard.test.js`). The answer is applied only on calm screens (`CALM_SCREENS` in `App.jsx`, reducer `APPLY_SERVER_STATE`); during session, flashcards or analysis it waits. The merge uses the last rendered state, but the round of a session just left is already applied in the reducer, so `APPLY_SERVER_STATE` keeps the further version of each card. The merge (`mergeStates` + `keepProgress`, `src/utils/stateMerge.js`) never drops completed blocks, subjects or card repetitions of either side. It fills progress only within the same subject (same id and a common block; blocks alone count only if one side has no id yet, and then only for the most similar subject: same name first, then most common completed blocks), so the same material in two subjects stays separate. Within one state the saved copy of the open subject is never the newer one: if a block is completed in both, the open one counts whatever the dates say (`subjectsOf`, UH-06). When it is known which result of a block is the newer one, the merge also gives it the later date (`dated`), so the next merge gets it right without knowing (F43). At the first contact with a server state without a save number (left by an older app version, which always saved on the device first), the device result of a block completed on both sides stays, whatever the dates say (`isFirst`, UH-06), unless the server has learned more: then the date decides (F45). Block results that did not exist yet when the server was last asked are newer than its answer (`lumo_sync_known` in localStorage, removed once the answer was evaluated). What counts as "further" is `learned()`: completed blocks, sessions, card repetitions, not `sicher` and not `blocksAnalyzedTotal`. The server rejects a save with less progress with 409 (`server/progressGuard.js`).
   - Deletion marks (`src/utils/deletions.js`, shared with the server, keep it free of imports): the state remembers deliberate removals as `deletions: { subjects: { id: time }, cards: { id: time } }` (ids of at most 100 characters and times only, max. 200 / 1,000, the field is missing until the first deletion). Before EVERY merge the marks of both sides are joined and applied to both sides (`joinMarks`, `applyMarks`); a marked subject takes its cards with it. A subject from data before Dec 2026 without an id gets one computed from its name and blocks (`legacyId`, `alt-…`, the same in every store), so a mark also hits a copy that still has no id, unless something was completed there after the deletion (LP-14, LM-13). Never give such a subject a time-based id. `restoredAt` is the time of the last backup import: older marks no longer count, and the imported state replaces an older one as a whole: on the device, in another tab (`tabSync.js`) and, with consent, on the server (`markReplace`). If the user consents only after the import, it is merged with the server state instead: they have never seen that state, and the server would reject the smaller one on every save (`tests/random/cases.js`). A new feature that removes subjects or cards must set the mark in the reducer (`addMark`) and still call `markReplace()` first (sends to `POST /api/state/replace`, needed for old servers and imports). Removing completed blocks or sessions has no mark: only `markReplace()`. Tests: `tests/deletions.test.js`.
   - **Never trust the device clock** (set by hand, empty battery): times in the saved state can lie in the future. So a mark is never earlier than the card or the last completed block of the subject it deletes (`addMark` looks them up), a backup the other side does not know moves behind all its times (`restoredLast`), on the server only the marks of a new backup count (`isNewBackup` in `planSave`), `asRestored` is always later than the previous import, a rating is recognised as counted by the number of repetitions, not by time (`isCounted`), and a new result of a block never gets an earlier `completedAt` than the one it replaces (`nowAfter` in `appReducer.js`; the later one wins in a merge). `reviewAt` continues from the stored FSRS data even if `last_review` lies in the future (`ts-fsrs` throws there, and the card used to start at zero). Any new comparison of two saved times needs a case in `tests/wrong-clock.test.js`. Known limits: `docs/PLAN-DATENSICHERHEIT.md` section 8.
   - Order of saves: only one save is on its way at a time, each carries `sync: { by, seq }` (random id of this browser storage, rising number, last one sent in localStorage `lumo_sync_sent`). The server stores it inside the JSON as `_sync` (never in `state` of an answer, it is returned next to it) and rejects an older one with 409 `code: 'outdated'`. If the server holds an own older save, the local state wins as a whole, without a merge; otherwise the older state would bring back exam dates or results. Requests without `sync` (old app versions) are accepted, their missing marks are added by the server. No database migration. `deleteServerState()` waits for the save on its way and holds back new ones.
5. The user is anonymous. An httpOnly cookie `lumo_uid` holds a random session token; only its SHA-256 hash is stored. The server creates a session (and sets the cookie) **only on `/api/state*`**, which the client calls only after consent. Every other route reads an existing cookie but never sets one, so `req.userId` can be `null` there. `DELETE /api/state` is the exception: it never creates a session and never sets a cookie (it only clears one that was sent), and it answers `ok: false` if the database failed. Any new client call to a sync route must be guarded by the consent check (`tests/cookie-consent.test.js`).

6. Settings → „Daten auf diesem Gerät löschen“ (`LocalDataDelete.jsx`, `utils/localDataDelete.js`) removes IndexedDB `lumo_db`, every localStorage key with the prefix `lumo_` and sessionStorage, and stops all writes meanwhile (`blockStorageWrites`). A new `lumo_*` key is covered automatically; a new storage layer must be added to `deleteLocalData`.

7. Only one tab writes (`src/utils/activeTab.js`, `tests/active-tab.test.js`). The page opened last takes over: `claimTab()` runs before the saved state is read, localStorage `lumo_active_tab` holds `<tab>.<content>` (two random ids). **Every write asks `isActiveTab()` directly before writing** (state, IndexedDB, server, notes, streak, import); if other tabs need to know about the change, call `markChanged()` afterwards (state, notes, consent and import do). The older tab shows `InactiveTabNotice.jsx` („Hier weitermachen“) and keeps its own content mounted but hidden: if nothing was changed meanwhile it simply goes on, otherwise it reloads. Merely opening a tab must not count as a change: a save that only brings the block counter from the server, or a card round caught up from an earlier page, is written but neither raises `lumo_project_rev` nor calls `markChanged()` (`nothingNew` in the save effect of `App.jsx`), so the older tab keeps typed text, a running analysis and its place in the round. One exception: when a tab has joined the two device stores (item 4), it calls `markChanged()` with its first save (`justJoined` in `storage.js`, not only once IndexedDB has confirmed it, AT-10b), because an older tab that could not read IndexedDB builds on an outdated state and must reload. A missing key or blocked storage means active, so nobody is locked out. A page that loads in the background waits until it is seen (`StartWhenSeen.jsx`). `tabSync.js` stays for tabs that still run an older app version; it picks one side, so a subject just created in the new tab can still be lost next to an old one (merging both was measured and brings deleted subjects back more often, `docs/PLAN-DATENSICHERHEIT.md` section 5). The random tester reports a write from the wrong tab as `zwei-schreiber`.

8. Notes (`src/utils/notesStorage.js`, the only place that knows the keys) stay on the device, outside the saved state, and never go to the server: `lumo_note_fach_<subject>_<block>` (note in „frei nachfragen“) and `lumo_note_fach_<subject>_<block>_<concept>` (note on a learning card). Before Dec 2026 the subject was missing (`lumo_notes`, `lumo_note_<block>_<concept>`), so a note showed up in the next subject under the same block number. Those keys are never changed, never read by a note field and never assigned by guessing: Settings lists them under „Notizen ohne Fach“ (`looseNotes`, also notes of subjects that no longer exist), an empty note field points there (`OldNotesHint.jsx`), and both backup formats contain them. „Neues Fach“ deletes no notes; deleting a subject removes exactly its own (`deleteNotesOf` in `App.jsx`, next to `DELETE_PROJECT`). Tests: `tests/subject-scope.test.js`.

### One learning session (`src/screens/session/SessionScreen.jsx`)

`FOCUS_RITUAL` (mood check, optional breathing) → `ELABORATION` (what do you already know?) → `CARDS` (`CardLearningPhase`: read, answer, feedback, self-rating, in-session repeat) → `CHECK` (explain the whole block; AI grades it) → `COMPLETE` (block is marked done **here**, on entering) → `LERNZETTEL` → optional `CONCEPT_MAP` → `SESSION_SUMMARY`.

The former extra step „Gesamtblock“ (explain the whole block at the end of `CARDS`) is gone: it asked for the same explanation as `CHECK`. `CardLearningPhase` reports the card ratings exactly once, in an effect on `phase === 'done'` (never call `onDone` from a handler or a state updater: values would be stale or saved twice; `tests/session-flow.test.js`). `CHECK` has a quiet „Pause machen“ while asking (block stays open, ratings are already saved), not after grading, because that would throw the result away.

Resume after a pause: when the card phase ends, `CARDS_DONE` puts `cardsDone: true` on the block (optional field; missing = old data). The next start of that block opens `CHECK` directly, with a quiet „Karten nochmal ansehen“ (only on resume, not right after the cards), and the card ratings are never saved a second time. `BLOCK_FINISHED` removes the field, so „Nochmal lernen“ starts at the front. Pausing in the middle of the cards sets nothing (the ratings given so far count). `keepProgress` (`stateMerge.js`) carries the marker over for the same block of the same subject, never onto a completed block; the tab sync does not. Text typed in `CHECK` is still lost on a pause (`tests/pause-resume.test.js`).

Side path from cards: "frei nachfragen" → `DEPTH_CHOICE` → `EXPLAIN` (chat) → `CHECK`.

### Value vocabularies (use these exact strings)

- Block `status`: `'not-started' | 'in-progress' | 'completed'`
- Block `confidence`: `'sicher' | 'unsicher' | 'grosse_luecken' | null` (set only by the AI grading). Block `selfRating` (`'sicher' | 'unsicher' | 'noch_nicht' | null`) is the user's own optional rating after grading; it is stored but does not change `confidence`.
- `difficulty`: `'leicht' | 'mittel' | 'schwer'`
- `goalType`: `'exam' | 'homework' | 'understand'`
- `learningStyle`: `'examples' | 'connections' | 'stepbystep' | 'analogies'`
- `mood`: `FocusRitualPhase.jsx` sends `'focused' | 'tired' | 'stressed' | 'overwhelmed' | 'good'`. `toSessionMood()` in `src/utils/sessionMood.js` translates that to `'good' | 'okay' | 'bad'`, the only values `getCardSystem()` and `CardLearningPhase.jsx` understand. Add a new mood in both places.
- Mascot `state`: see `MASCOT_IMAGES` in `LumoMascot.jsx`
- Flashcard `status`: `'new' | 'learning' | 'review' | 'mastered'`; rating quality `0–3` (Again, Hard, Good, Easy)
- Flashcard `id`: new cards get `newFlashcardId()` (`src/utils/flashcardId.js`); older cards keep `<block>-<number>`. Never rename existing ids: sync merge and `progressGuard` match cards by id. The id says nothing about the subject.
- Card `aspect` (flashcards only): `'verstehen' | 'anwenden'`; missing (old cards) counts as `'verstehen'` (`aspectOf()`).
- Card inflation (`src/utils/cardLimits.js`, used by `ADD_FLASHCARDS`): a new card whose normalised question equals a card of the same block (same `blockId` and `blockTitle`) is not created; neither is one whose normalised concept and `aspect` equal an open (not `mastered`) card of the same block and subject (only identical concepts are recognised). `generate-flashcards` gets those open concepts as `existingCards`. A new card may name one of them in `covers_concept` ("tests the same knowledge", for reworded gaps). `applyCoverage()` (`server/flashcardPrompt.js`) checks it against the sent list only (the server knows no other cards): valid and same `aspect` → the card is dropped; valid and other `aspect` → created with the listed concept; empty or unknown → unchanged, unknown ones are counted as `invalid_covers` in the `[AI]` line. The field never reaches the client and is not stored (`tests/flashcard-coverage.test.js`). The server imports `normalizeQuestion`/`aspectOf` from `src/utils/cardLimits.js`: keep that file free of imports. One completion creates at most `MAX_NEW_CARDS_PER_COMPLETION` (5) new cards. Nothing existing is changed or deleted. There is deliberately no per-block cap: undecided until measured on the real model (`tests/card-inflation.test.js`).
- Flashcards on completion (`BlockCompletePhase.jsx`): the first completion of a block with gaps calls `generate-flashcards` automatically. A repeat (`isRepeat`, `SessionScreen` notes at mount whether the block was already `completed`) makes no AI call until the user taps „Karteikarten für diese Lücken erstellen“: one call, then „N neue Karteikarten angelegt.“ (counted in the stored cards, so the duplicate lock is respected) or „Dazu hast du schon Karten.“. An error, a pause, an unusable answer or an empty list for a block without any card shows the calm failure text and keeps the link. Reason: the duplicate lock misses reworded gaps (`docs/MESSUNG-2026-12-20-2.md`). Tests: `tests/repeat-cards.test.js` with the stateful hook stand-in `tests/helpers/hooksStateful.js`.
- Deleting a card: the ✕ in `FlashcardScreen.jsx` (aria-label „Karte löschen“) only opens `ConfirmDeleteCard.jsx` („Karte löschen?“, focus on „Abbrechen“, Escape and tap outside close without deleting). Only „Löschen“ calls `onRemoveFlashcard`, i.e. the unchanged `App.jsx` path with `markReplace()` and `REMOVE_FLASHCARD` (`tests/card-delete-confirm.test.js`).
- Ratings of the card phase (`src/utils/ratingJournal.js`): every tap goes into `state.pendingRounds` at once (`RATE_CARD`), so it is saved on the device before anything can interrupt the round: `[{ id, projectId, blockId, blockTitle, ratings: { concept: { q, at, card, reps } } }]` (`card`, `reps`: which flashcard was meant and how often it had been reviewed at the tap; rounds from older versions lack both); per round and concept the last rating counts. The flashcards change only when the card phase ends, no matter how it ends: `APPLY_ROUND` computes FSRS and removes the round in ONE reducer step, so nothing counts twice. `SessionScreen` triggers it at the normal end and when it leaves `CARDS` („frei nachfragen“, pause: `onLeaveCards`). Rounds of an earlier page (reload, crash) follow once after IndexedDB was read (`APPLY_LEFT_ROUNDS`), with the time of the tap (never a future one); a card reviewed or created after the tap is skipped, recognised by `card` and `reps`, by time only in old rounds. If the card gets further in another way while a tap is still open (reviewed as a flashcard, another round, a state from IndexedDB), `keepOpen()` moves `reps` along, otherwise the tap would look counted: every new place that raises repetitions needs it. „Karten nochmal ansehen“ still counts nothing. A tap belongs to the card it was meant for (`card`), even if that card is `mastered` by the time the round is applied (F44). The field is in the snapshot only while a round is open and never goes to the server (`serverSync.js` strips it, `syncController.js` ignores it). Do not compute FSRS in a screen or in `App.jsx` (`tests/rating-journal.test.js`).
- Which flashcard the session rates (`src/utils/rateTarget.js`, used by `ratingJournal.js`): `findRateTarget()` takes the one card whose normalised concept equals the learning card's concept, in the current block (`blockId`) and subject (`projectId` = the subject of the round, fixed at its first tap; a card without `projectId` only if `blockTitle` matches), `aspect` „verstehen“ or missing, not `mastered`. **Exactly one** candidate is rated; none or several: nothing is rated and the card stays due as usual. „anwenden“ cards are never rated by the session. Cards created in the same session do not exist yet when the session rates (they are made on completion). Quality mapping and FSRS update are unchanged. Unknown: how often a learning card's concept equals a flashcard's concept (two separate AI calls), so this can only rate fewer cards than before (`tests/rate-target.test.js`).
- Overwrite guard (`src/utils/projectGuard.js`, used by `SAVE_CURRENT_PROJECT`, `CONFIRM_MATERIAL` and `ADD_FLASHCARDS`): if saving under `activeProjectId` would drop a completed block (id + title) of the stored subject, or if both have blocks but not a single one in common (`wouldReplaceOther`, also protects a subject without any completed block), the current state is saved as a NEW subject instead (new id, nothing removed, so no `markReplace`). If completed blocks were protected, one calm log line goes to `/api/client-error` (fixed words and a number, never a name, at most once per page load). An empty work state never replaces a subject with blocks. `ANALYSIS_CANCELLED` and `BACK_TO_STEP2` save too (`saveUnsavedWork`): after a cancelled or failed „Neu analysieren“ the first analysis would otherwise be dropped by „+ Neues Fach“. `SET_MATERIAL` (form submitted) first saves a subject that is still in the work state and starts a new one: with no saved subject those two actions lead back to the form, not to the list. `ADOPT_SNAPSHOT` (server state, other tab) does the same while „Meine Fächer“ is open, because that screen shows and loads only `projects`; if the entry is already the same it changes nothing (a new time stamp each time would make two tabs write forever; `tests/sync-guard.test.js`). „+ Neues Fach“ must never clear the storage: tapped twice in a row it changes nothing in the state, so the save effect would write nothing back and everything would be gone. The line is sent from `App.jsx` (`dispatchGuarded`), not from the reducer: every dispatch of `SAVE_CURRENT_PROJECT` / `RESET_TO_ONBOARDING` / `CONFIRM_MATERIAL` / `START_BLOCK` / `ADD_FLASHCARDS` must go through it. Same yardstick as `server/progressGuard.js`.
- What belongs to a subject is stored with it in `projects[]`: `goalType`, `goalDate`, `sprintMode`, `learningStyle`, `examResult`, blocks and colour. Subjects saved before Dec 2026 lack date, sprint and learning style: opening one shows no date (never the previous subject's), the learning style stays as it is. Every place that copies a subject must carry the fields: `SAVE_CURRENT_PROJECT`, `LOAD_PROJECT`, `DELETE_PROJECT`, `EMPTY_WORK` (`deletions.js`), `workAsProject` (`stateMerge.js`).
- Card subject (`projectId`, new cards only): `ADD_FLASHCARDS` stamps `state.activeProjectId` on each new card (assigning one first if empty). `BlockCompletePhase` passes the subject the AI call started in (`action.projectId`): if another subject is active when the answer arrives (`lateSubject()` in `projectGuard.js`), the cards go to the original subject and `activeProjectId` stays; if that subject was deleted, no cards are created. Callers without `projectId` get the active subject as before (`tests/repeat-cards.test.js`). `ANALYSIS_SUCCESS` assigns the id, so a subject has one as soon as it has blocks (without it a deletion mark could not hit the copy on the server). `CONFIRM_MATERIAL` replaces it with a fresh one if `activeProjectId` still points to a subject that has completed blocks the new material lacks; `START_BLOCK` does the same, because „Jetzt starten“ in the analysis view skips `CONFIRM_MATERIAL`. `SAVE_CURRENT_PROJECT` keeps the id. Old cards stay without the field; displays filter by it (next line). `mergeCardLists` returns the winning copy whole, so a copy without the field winning drops it (card survives, FSRS untouched; `tests/card-subject-id.test.js` KS-04).
- Cards per subject (`src/utils/cardsOfSubject.js`): displays get `subjectCards` from `App.jsx`; a card is hidden only if its `projectId` belongs to another saved subject (old and orphaned cards stay visible). Block counters additionally require a matching `blockTitle` for cards without the active `projectId`. Saving, sync and rating use `state.flashcards` unchanged. `DELETE_PROJECT` also removes the cards with exactly that `projectId` (never cards without one; already orphaned cards are not cleaned up). „Meine Fächer“ gets all cards and shows due cards per subject by `projectId` only (cards without it are not counted).
- Counters in `FlashcardScreen.jsx`: tiles, „1 / N“, queue and due cards all come from one list (`baseCards` = all cards, or only the subject of the tapped chip; tapping again clears it; „Alle“ includes mastered cards). The end screen only counts cards of this round (`activeQueue`); „morgen wieder fällig“ means due tomorrow by calendar day, cards still due today get their own sentence. The dashboard says „Karten warten“/„fällig“ only for due cards. The Lernstand shows a percent ring only for completed blocks. „N Karteikarten warten“ in `WeakSpotsScreen.jsx` counts due cards only. The AI's intro card „Überblick“ is not a learned concept: displays count with `learnedConcepts()` (`src/utils/learnedConcepts.js`), stored cards are unchanged (`tests/display-counts.test.js`).
- Flashcard `difficulty`: the display level `'leicht' | 'mittel' | 'schwer'`. The FSRS number lives only in `fsrs.difficulty`. Cards saved before Dec 2026 may still hold a number in `difficulty`: read it with `displayDifficulty()` (`src/utils/cardDifficulty.js`), never rewrite it.
- Exam/deadline dates (`goalDate`, `YYYY-MM-DD`): count days only with `daysUntilDate()` (`src/utils/examDays.js`, local calendar days). `new Date('YYYY-MM-DD')` is UTC and is off by one day in Germany.
- Field names that come from the AI schema are snake_case (`visual_type`, `visual_data`, `pretest_question`, `why_question`, `subject_color`). Everything else is camelCase. The saved snapshot uses `projectName` / `materialName`, while state uses `topic` / `fileName`.

## 3. Folder map

```
server/
  index.js          Express app: security headers, CORS, session cookie, rate limits, all /api routes
  prompts.js        LUMO_PERSONA + one system prompt and one JSON schema per AI task
  validation.js     tiny request validator + one <ROUTE>_REQ schema per route
  materialUtils.js  text truncation, PDF size, DOCX rejection, response parsing
  db.js             SQLite: migrations, users, sessions, state blob, streak, free-block counter
  db.test.js
src/
  main.jsx          React root + ErrorBoundary
  App.jsx           global state, persistence effects, screen switch, all handlers
  state/appReducer.js   SCREENS, initialState, every action
  api/lumo.js       the only place that calls /api/* AI routes
  screens/          one file per screen; onboarding/, dashboard/, session/ subfolders
  components/       shared UI (LumoMascot, Button, ErrorBanner, SkeletonLoader, CardVisual, …)
  hooks/            useChronoBias (evening palette), useSpeechInput (voice)
  utils/            storage.js (IndexedDB + localStorage), projectStorage.js (re-exports),
                    serverSync.js, fsrs.js, sm2.js (queue order only), subjectColors.js,
                    planLimits.js, projectExport.js, notesStorage.js, blockProgress.js
  styles/index.css  design tokens (:root), base elements, .screen, dusk mode, mobile overrides
  styles/app.css    component classes (.lumo-btn, .text-link, .error-banner, …)
tests/              API, validation, security, concurrency, reducer tests
public/             manifest.json, icons, mascot/*.webp
.github/workflows/ci.yml
railway.json, nixpacks.toml, render.yaml, Procfile   deployment configs
audit/, product-audit/, claude/, LUMO_*_REPORT.md   past audit reports
```

The audit folders are **dated snapshots, not instructions**. They explain the ID codes you see in comments (`S-07`, `H-03`, `P-BE-05`, `F003`, `P2-UX-04`, `K-01`). Never trust a report's claim about the code without checking the code. Do not edit the reports.

`README.md` is partly out of date (it still says "no database").

## 4. Commands

```bash
npm ci                 # install exactly what package-lock.json says (needs Node 22)
npm run dev            # frontend http://localhost:5173 + backend http://localhost:3001
npm run build          # production build into dist/
npm start              # run the server only (production mode needs NODE_ENV, DB_PATH, FRONTEND_URL)
npm test               # 1754 tests in 126 files, no network, no API cost (Anthropic client is mocked)
npm run test:random    # long random run (4000 sequences, 2000 of the targeted series, 2000 with a wrong clock, 2000 with failing storage, 1500 with both stores down at once, 5-6 minutes, no API cost); see "Random tester" below
node --test tests/input-validation.test.js    # run one test file
node scripts/golden-set-eval.mjs --quick --yes   # 10 REAL Claude calls (~5 cents) against the running dev server; without --yes it is a dry run. Measures F024 (misconceptions found / invented).
```

**Random tester** (`tests/random/`, short part in `tests/random-tester.test.js`): the real app (`src/main.jsx`, real React) runs in a simulated browser with virtual time against the real Express server with a throwaway database; only the AI is mocked. It taps visible buttons, keeps a "book" of what the user did (`steps.js`) and compares it with the stored state (`rules.js`: nothing disappears, nothing deleted comes back, every rating counts once, everything stays in its subject, device and server agree, nothing is sent without consent). Every run is repeatable from its start value: `node tests/random/run.js --seed 17 --shrink`. Start values from 1,000,001 on (`AIMED_FROM` in `steps.js`) are short sequences around places that already had bugs (server answer comes late, while the overview is open or in the middle of a card round; first analysis left through „Neu analysieren“). If a new bug needs luck to be found, add a beginning for it there: seeds below stay the same. From 2,000,001 on (`CLOCK_FROM`) the same sequences run with a device clock that is set wrong in between, sometimes with an IndexedDB that does not answer (3,000,001 on: the targeted ones). From 4,000,001 on (`STORAGE_FROM`) the device stores fail one after the other while the user goes on learning: full, unreadable, hanging or slow (`traege`), changed between two page loads. From 5,000,001 on (`BOTH_FROM`) IndexedDB also fails while localStorage is full. A state that is stored nowhere for more than 9 s must be reported by the app (rule `stumm`). A lost state is excused only if neither store worked when the page closed or at its last try less than 12 s before (`lose` in `browser.js`). `cases.js` holds one directed sequence per known bug: `open: true` = still there, `open: false` = fixed and must stay fixed. `tester.open()` gives a test a browser it drives itself (`tester.open({ speech })` with a stand-in for reading aloud). After a change to state, storage, sync, sessions, notes or cards run `npm run test:random`; a new button text must be added in `steps.js` (a harmless one also in `HARMLESS`, the step `stoebern` taps those at random), a new saved field usually needs a rule. No rule may be violated any more. A new rule goes into `RULES` (`rules.js`) and needs a built-in fault in `FAULTS` (`cases.js`, a changed line of the app or a changed `server`) that makes it fire, otherwise the self-test fails.

- Required Node version is **22** (`engines`, `.node-version`).
- `.env` needs `ANTHROPIC_API_KEY`. See `.env.example` for the rest.
- In dev the backend port comes from `LUMO_API_PORT`, **not** `PORT`. Preview tools set `PORT` to the frontend port, which is why the code ignores it in dev.
- In Claude's desktop app, start the app with the `lumo` entry in `.claude/launch.json`. The `lumo-dist` entry serves the built `dist/` on port 4173 (no API), which is the only way to test the service worker locally.
- The service worker uses `registerType: 'prompt'`: a new version waits until the user taps "Neu laden" in `UpdatePrompt.jsx`. To test it, build, open `lumo-dist`, change something, build again, reload. Never start a second dev server while one runs (`strictPort` makes it fail).

### On the owner's Windows machine (checked 2026-11-13)

- Installed Node is 24, not 22, and there are no C++ build tools. Plain `npm ci` fails while compiling `better-sqlite3` **and leaves `node_modules` empty**. Use `npm ci --ignore-scripts`. Build, dev server and SQLite worked after that.
- `npm test` passes completely with `npm ci --ignore-scripts`.
- Work is often done in cloud sessions and pushed to GitHub, so this folder can be far behind. **Run `git fetch` and `git status -sb` before reading or changing anything.** If it says "behind", say so and fast-forward first.

## 5. Coding rules

**Language**
- UI text: German, informal "du". Use `–` (en dash), `…` (with a space before it), `„…"` quotes, `→` on forward buttons.
- Code comments: German, and they explain **why**, often with a finding ID or a source. Match that. Identifiers: English.
- Commits: `feat: …`, `fix: …`, `perf: …`, `docs: …`, `design: …`; add the finding ID in brackets when there is one, e.g. `fix(P2-BUG-01): …`.

**JavaScript / React**
- ES modules everywhere; always write the file extension in imports (`./x.js`, `./X.jsx`).
- Function components, hooks, default export per component file.
- Derived values must be declared **before** any hook that uses them, and module-level style constants before the component. Breaking this crashed the app twice ("Cannot access … before initialization"). See the comment above `currentBlock` in `App.jsx`.
- `SessionScreen` re-renders every second (timer). Any callback it passes to a phase that uses it in a `useEffect` dependency list must be wrapped in `useCallback`, or the phase's timers restart forever.
- Reset per-block state with `key={block.id}`, not manual resets.
- Async effects: use a `cancelled` flag and clean up timers.
- Wrap every `localStorage` / IndexedDB access in `try/catch`. Storage can be missing or full.
- Guard data that came from storage or the AI: `(blocks || []).filter(Boolean)`, `card?.concept`.
- New screens that are not needed at first paint are loaded with `lazy()` in `App.jsx`.
- Reducer cases are spread-based and must stay safe to run twice (`BLOCK_FINISHED` is idempotent on purpose).
- Named constants instead of magic numbers for delays and limits.

**Backend**
- Every AI route has the same shape: `validate(X_REQ, req.body)` → 400 on failure → `askLumo({ system, userContent, schema, maxTokens })` → `res.json({ data })` → `catch (err) { sendFriendlyError(res, err) }`.
- Errors shown to users are short, warm, German sentences. Never a stack trace, status code or English SDK message. Validation failures (`server/validation.js`) always return the same calm text; the detail (field and rule, never the value) goes to the log as `[Validation]`. Pause/„nicht erreichbar“/„viel los“ messages use the neutral `.error-banner--calm` (`src/utils/calmNotice.js`). A technical failure of card grading is never shown as a verdict (`evalFailed`, `isGoodAnswer` stays `null`).
- `/api/analyze` drops blocks without real content (`dropPlaceholderBlocks` in `server/materialUtils.js`: empty or exactly „Platzhalter“/„Placeholder“, a fixed list, never "contains") and then fits `totalBlocks` and `recommendedOrder`. No block left → the calm standard error, nothing counted (`tests/placeholder-blocks.test.js`).
- Block count (`ANALYZE_SYSTEM`): follows concepts AND amount of material. Very short pasted text (about 100–200 words) gets 2–3 blocks and 5–10 minutes each; not for PDFs or a topic without material. Merging must not drop content. Counts stay in the prompt, never in the schema. Measured in `docs/MESSUNG-2026-12-22.md` with `scripts/analyze-blocks-eval.mjs` (real calls, dry run without `--yes`): short texts fit, one of 27 core contents of the long text was missing.
- Every way out of the running analysis must go through `handleLeaveAnalysis` (it aborts the request); the wordmark does too. Otherwise the late answer puts its blocks under the subject opened meanwhile (`tests/leave-analysis.test.js`, runs the real `App.jsx` with `tests/helpers/hooksApp.js`).
- Late AI answers: the answer may only land where it was asked for. Protect every call in one of four ways: abort on leaving (`startCardRequest`), name the subject from the start of the call (`projectId`), check that the same card/term is still open (`CardLearningPhase.jsx`, `sameCardCheck`), or keep it only in the screen that asked. A new call in `src/api/lumo.js` or a new call site makes `tests/late-answers.test.js` (SA-08) fail until it is classified there.
- Double taps: `App.jsx` swallows a second tap within 300 ms at the same spot if it lands on ANOTHER button (`src/utils/doubleTap.js`, capture listener); the same button twice still gets through, and so does every click without a finger (keyboard, screen reader: `detail` 0 or no coordinates). So a button that waits before it moves on needs its own lock: `handleNext` / `handleRating` in `CardLearningPhase.jsx` leave each card only once (`leftIndexRef`) and set a fixed target index. A missing card ends the card phase calmly and keeps the ratings (`tests/double-tap.test.js`).
- `CardVisual.jsx` draws no box when a visual has no content (`hasContent`; titles and axis labels alone do not count).
- Client side: every AI route in `src/api/lumo.js` passes its answer through a check in `src/utils/aiResponse.js` (right fields, non-empty). An empty or malformed answer becomes the calm standard error, never a crash or a half-filled screen (`tests/ai-response-shape.test.js`). A new route needs its own check there.
- Reading aloud goes only through `src/utils/speechOutput.js`: ask `canSpeak()` and show no button without it, stop with `stopSpeaking()`. Some browsers have no `speechSynthesis` or only half of it; the flashcards used to crash there (`tests/speech-output.test.js`). Voice input hides itself (`useSpeechInput.js`).
- When an AI call fails, **never invent a result** (no "isGood: true", no word-count grading). Show the error or a neutral message.
- JSON schemas: every object has `additionalProperties: false` and a `required` list. Put count limits ("3–5 cards") in the prompt text, not in the schema. Optional fields are simply left out of `required`.
- User material goes inside `<lernmaterial>` tags after `escapeLernmaterialTags()`. Keep that.
- Never return `userId`, never log secrets, keys or users' learning content.
- AI errors: `server/aiErrors.js` maps every failure to a class (`input_too_long`, `output_too_long`, `overloaded`, `config`, `budget` (eigenes Tagesbudget, siehe unten), `billing` (Guthaben leer oder Nutzungslimit erreicht: ruhige „nicht erreichbar"-Meldung), `timeout`, `parse`, `refused` (stop_reason `refusal`: calm HTTP 422, not 500), `client_abort` (user left, decided by the abort signal; log only), `network` (connection to the API failed or dropped; users see the general friendly text), `other`) and a German message; `config` (401/403/404) is only spelled out in development. Every `askLumo` call passes its `route` and writes ONE `[AI]` log line (route, stop_reason, tokens, ms, ms_first_token = time to the first content chunk or null, class, status; `generate-flashcards` adds `invalid_covers`, a number) – never content, file names, IP, cookies or API error text.
- Backup import (`src/utils/backupFormat.js`, used by `importProject`): replaces both storages (`replaceProject`) and blocks every other write until the page reloads, so a late AI answer cannot overwrite it; marks inside the file are ignored, `restoredAt` is set. It reads v1 and v2 files, checks the shape before writing anything, drops null entries in lists, writes only `lumo_note_…` note keys and the old `lumo_notes` (merged per block, the backup wins), rejects newer formats calmly (`tests/data-errors.test.js`). It is all or nothing: notes and streak are written first and put back if anything does not fit.
- Daily AI budget (`server/aiBudget.js`): every AI call goes through `askLumo`, which reserves the estimated maximum cost, then books the real token cost (aborted calls are estimated). Env `DAILY_AI_BUDGET_USD` (default 3, `0` = AI off), per UTC day, warning line `[AI-BUDGET]` at 80 %, HTTP 503 „Lumo macht für heute Pause. Morgen geht es weiter.". **The counter is in memory and resets on every restart/deploy.** Prices are tied to `MODEL`: change both together. Never call the Anthropic client outside `askLumo`. Every AI call in the app must show that sentence on 503 (`src/utils/budgetPause.js`, `tests/budget-pause.test.js`); YouTube is exempt because the server falls back to a search without AI.
- Client errors: `POST /api/client-error` (`server/clientError.js`, `src/utils/errorReport.js`) writes ONE log line with type, screen name and a scrubbed, ≤200-char message. Never add stack traces, user content, IP, user agent or cookies to it; keep client and server scrub rules identical.
- `blocksAnalyzedTotal` is owned by the server. The client value is display only; locally it rises once per analysis, in `CONFIRM_MATERIAL` or in `START_BLOCK` when started from the analysis view (`tests/data-safety.test.js` DS-01b).
- Database changes: append a new function to `MIGRATIONS` and raise `SCHEMA_VERSION`. Never edit an existing migration.
- Do not loosen Helmet/CSP, the CORS whitelist, `trust proxy`, body limits, rate limits or the concurrency gates. If a feature needs a new external origin, add exactly that origin to the CSP and say so.
- `trust proxy` is `3` and assumes the chain Client → Cloudflare → Render (socket 127.0.0.1, X-Forwarded-For = client, Cloudflare edge, Render-internal IP; read from a production log of 2026-11-24). Cloudflare appends to X-Forwarded-For, so entries sent by the client are ignored. If hosting or the proxy chain changes, check it again: with fewer hops the client IP can be faked.
- Dependencies are pinned to exact versions. Do not upgrade, do not run `npm audit fix`, do not change `MODEL` unless asked.

**Limits that must stay in sync** (change both sides together)
- Timeouts: client 60 s (`src/api/lumo.js`) > server 55 s (`CLAUDE_TIMEOUT_MS`). Only `/api/generate-cards` differs: client 95 s > server 90 s (`CARDS_TIMEOUT_MS` in both files), `max_tokens` 2,500 (`CARDS_MAX_TOKENS`). Pass the timeout to the SDK call too (it has its own deadline until the response starts). Keep it below Cloudflare's 125 s origin read timeout.
- Material text: server cuts at 32,000 chars (`MAX_MATERIAL_CHARS`); the onboarding form warns at the same number (`BACKEND_LIMIT`).
- Topic: optional in the UI, required by the server (`ANALYZE_REQ.topic`, max 500). The client always sends `resolveTopic()` (`src/utils/topic.js`: own topic, else file name, else „Mein Material“); keep the server strict.
- Files: max 5 and 7 MB raw in total (`MAX_FILES`, `MAX_TOTAL_FILE_SIZE` in `OnboardingScreen1.jsx`; `MAX_FILES` in `server/index.js`, `MAX_PDF_BYTES_RAW` in `materialUtils.js`). The `/api/analyze` body limit is 10 MB because base64 adds a third. DOCX rejected on both sides.
- PDF pages: max 50 per PDF (`MAX_PDF_PAGES`), counted without a library in `server/pdfPages.js` (authoritative; the browser pre-check `src/utils/pdfPages.js` only counts plain-text page objects and never over-counts). Encrypted or non-PDF files get the calm „kann ich nicht öffnen“ text. Budget reservation for PDFs is by pages, 150,000 tokens when the count is unknown. Texts and limit must match on both sides (`tests/pdf-limits.test.js`, method in `docs/PDF-GRENZEN.md`).
- Lists in AI requests (`cards`, `uncertainConcepts`, `existingCards`): max. 10 entries, 2,000 chars each (`cards`: concept + explanation; `existingCards`: concept + aspect, the client caps the concept at 500). Server `server/validation.js`, client `src/utils/requestLimits.js`.
- Free limit (beta): 60 blocks. Server `FREE_BLOCK_LIMIT` in `server/db.js` (env `FREE_BLOCK_LIMIT`, default 60), display value in `src/utils/planLimits.js`; change both together. Never deletes anything.
- Rate limits (`server/rateLimits.js`, production only): analyze 10/h per session plus 40/h per IP; `/api/state` 120/15 min per session (cookie `lumo_uid`; without a session per IP) plus an IP cap of 600/15 min; everything else under `/api` 200/15 min per IP, `/api/health` excluded. 429 bodies carry `retryAfter` (seconds) and a calm German text with minutes. That the limits really act in the production app (mount position, `trust proxy`) is checked by `tests/rate-limits-echte-app.test.js`.
- Analyze gate (`server/analyzeGate.js`): max 3 analyses at once, behind them a FIFO queue of max 10 waiting requests, each waiting at most 25 s (`ANALYZE_QUEUE_WAIT_MS` only shortens it, for tests). A full queue or an expired wait returns a calm 429 (`retryAfter` 10) and is refunded to the hourly analyze limit (`refundAnalyzeAttempt`). Because of the wait, the client timeout for `/api/analyze` is 85 s (`ANALYZE_TIMEOUT_MS` in `src/api/lumo.js` = 25 + 55 + 5 s reserve, below Cloudflare's 125 s). Change gate and client timeout together (`tests/analyze-queue.test.js`).

## 6. Design rules

**Tokens.** All colours live in `:root` in `src/styles/index.css`. Use `var(--…)`.
- Backgrounds: `--bg` < `--bg-elevated` < `--bg-card` < `--bg-card-bright`
- Accent: `--gold`, `--gold-soft`, `--gold-light`, `--gold-glow`, `--border-gold`
- Text: `--text-primary`, `--text-secondary`
- Meaning: `--green` (understood), `--amber` (warning), `--red` (an orange tone, real errors only)
- Text on a gold surface is always `#1a1206`, never white.
- Never append an alpha suffix to a colour that can be a token: `${color}cc` with `var(--gold)` is invalid CSS and the element becomes invisible (that hid the dashboard progress bar). Use `color-mix(in srgb, ${color} 33%, transparent)`; `tests/display-counts.test.js` guards it.
- Contrast: small text needs 4.5:1 (WCAG AA). Never dim text with `opacity` (it stacks with parent opacity and ignores dusk mode); pick a lighter colour token instead. Text on amber (`--amber`) is `#1a1206`, never white (white is only 3.4:1).

**No red.** Red triggers shame and shutdown in this audience. Gaps, wrong answers, "no idea", low retention, deadlines and bad grades are shown in gold, amber or neutral grey. `--red` is only for genuine failures (network, API) inside `.error-banner`. One existing exception is not a licence: YouTube's brand red in `YoutubePanel.jsx`.

**Dusk mode.** From 20:00 to 05:59 `useChronoBias` sets `data-dusk` on `<html>` and the gold tokens turn amber. A hard-coded `#D4A843` or `rgba(212,168,67,…)` will not switch. In new code use the tokens.

**Styling method.** The codebase styles almost everything with inline `style={{ … }}` objects plus a few shared classes. Follow the file you are in. Shared classes worth knowing: `.screen` + `.screen-content` (every full screen), `.lumo-btn--primary|secondary|waiting|ready` (or `<Button variant>`), `.text-link`, `.back-link`, `.error-banner`, `.lumo-card-reveal`, `.lumo-mood-tile`.

**Type.** Body is 16px system sans. `h1` inside `.screen-content` is Instrument Serif italic 28px (emotional moments). Nunito is for the wordmark. The sizes actually used: 11–12px uppercase labels with letter-spacing, 13–14px secondary text, 15–16px body, 17–22px emphasis. Common radii: 8, 10, 12, 14, 20.

**Layout.**
- Mobile first. Under 600px, `index.css` forces `h1` 22px, `h2` 18px and `.screen-content` gap 16px with `!important`; your inline values lose there.
- Never use `100vh`. Use `var(--dvh, 100dvh)` so the iOS keyboard does not cover inputs.
- Fixed layers already in use: wordmark 10, sticky bars 40–50, toasts 100, feedback button 900, install banner 1000, feedback sheet 1500, modals 2000, sync error 9999. Check before adding one, and check it against the cookie banner and feedback button at the bottom.
- New inputs keep the base 16px font size (smaller makes iOS zoom in on focus).

**Behaviour.**
- One primary action per screen, visible without scrolling. Everything else is a quiet text link.
- Every step has a way out or a skip. Never trap the user.
- Destructive actions need a second confirmation.
- Loading uses content-shaped skeletons from `SkeletonLoader.jsx`, not spinners or blank screens.
- No countdown pressure, no "X wrong", no visible failure counters. Time is shown as time spent, never time left.
- Praise the effort, not the person: "Du hast das hergeleitet." Never "Richtig!", "Super!", "Du bist gut."
- Motion is subtle and short. `prefers-reduced-motion` is handled globally; do not bypass it with JS-driven animation.
- Accessibility: real `<button>`s, `aria-label` on icon-only buttons, keep the gold `:focus-visible` outline.
- Mascot: `<LumoMascot state size />`, `.webp` files only.
- Icons: use `<Icon name size />` from `src/components/Icon.jsx` (inline SVG, inherits text colour). Do not add new emoji as icons; they look different on every platform. Functional icons in the session and onboarding are replaced. Emoji that stay on purpose, because they are content and not UI: the four mood faces in `FocusRitualPhase`, the quiz chips in `OnboardingScreen1`, celebrations (✨ 🎉 🏆), the exam grades and the feedback categories. Dashboard, Fächer, Lernstand and Einstellungen use `Icon`; the flashcard screen and a few banners still use emoji.
- The cookie banner publishes its height as `--cookie-banner-h` on `<html>`; `.ob-screen` and the feedback tab keep clear of it. Use the variable for any new bottom-aligned element that must not sit under the banner.
- The fixed wordmark has a fade strip behind it (`LumoWordmark.jsx`). A screen whose content starts at the top needs about 64px top padding so its header does not sit under the logo.

**Misconceptions.** `/api/evaluate-understanding` returns `misconceptions` (array of strings, usually empty; a gap is not a misconception). The server normalises it (`normalizeMisconceptions`), the UI shows it in amber above "Das fehlte noch". The card-level feedback (`evaluate-card-answer`) returns `misconception` the same way (a string, `''` = none; `normalizeCardMisconception`); `CardLearningPhase.jsx` shows it in amber in the feedback phase and in the repeat round. Whether the model really names real misconceptions and stays quiet on gaps is only measured by the Golden Set, not by the mocked tests.

**Voice of Lumo** (`LUMO_PERSONA` in `server/prompts.js`): calm, warm, direct, first person "ich", max 3 short sentences, no emojis in AI text, no empty praise, one thing at a time. UI copy you write must sound the same.

## 7. Recipes

**Add a screen:** `SCREENS` constant → reducer action that sets `screen` → render branch in `App.jsx` (lazy import unless needed at start) → a way back.

**Add a saved state field:** `initialState` → `createInitialState` → `dataOf` (used by `HYDRATE_FROM_STORAGE` and `ADOPT_SNAPSHOT`) → the `snapshot` object **and** the dependency array of the save effect in `App.jsx`. If it belongs to one subject, also `SAVE_CURRENT_PROJECT`, `LOAD_PROJECT`, `DELETE_PROJECT`, `START_NEW_PROJECT`. Old saved data will not have the field: always default it.

**Add an AI endpoint:** prompt + schema in `prompts.js` → `X_REQ` in `validation.js` → import both and add the route in `index.js` → method in `src/api/lumo.js` → cases in `tests/input-validation.test.js` → UI with skeleton, friendly error, retry.

**Add a prop:** pass it where the component is rendered **and** destructure it in the component. Check both ends.

## 8. Mistakes a weaker model makes here, and how to avoid each

1. **Working on a stale checkout.** This folder was once 88 commits behind GitHub. → `git fetch` first; never write docs or fixes against old code.
2. **Trusting `npm run build` as proof.** The build passed while the app crashed on load. → Always open the app and read the browser console.
3. **Running plain `npm ci` on the Windows machine.** It wipes `node_modules` and fails. → `npm ci --ignore-scripts`; if an install fails, check that `node_modules` still exists.
4. **Guessing field names.** `projectName` vs `topic`, `status === 'completed'` vs an invented `completed` flag, `subject_color` vs `subjectColor`. → Open `appReducer.js` and the schema before using a field.
5. **Adding a prop on one side only.** → Follow the prop from `App.jsx` to the component (`DashboardScreen` once read two props `App.jsx` never passed).
6. **Using red, or a hard-coded gold.** → Section 6. Search your diff for `red`, `#D4A843`, `rgba(212`.
7. **Declaring a derived `const` below a hook that reads it.** → Derived values first.
8. **Passing an inline arrow function from `SessionScreen` into a phase effect.** → `useCallback`.
9. **Adding a state field in one place.** It then vanishes on reload or when switching subjects. → Recipe in section 7.
10. **Putting `maxItems`/`minItems` in a schema or forgetting `additionalProperties: false`.** → Limits go in the prompt.
11. **Faking success when the AI call fails.** → Show the friendly error. No silent grading.
12. **Leaking technical errors or English text into the UI.** → German, warm, short.
13. **Reaching for libraries** (router, Tailwind, Redux, zod, axios, icon packs, TypeScript). → Not without being asked; `validation.js` exists precisely to avoid a dependency.
14. **Using `PORT` in dev, `100vh`, or `app.get('*')`** (Express 5 rejects it). → `LUMO_API_PORT`, `var(--dvh)`, path-less `app.use`.
15. **Burning API money.** Every card, hint, grade and re-explanation is a paid call. → Tests use the mock client (`__setClientForTesting`). In the browser, test AI flows once, on purpose. Do not add background or "pre-warm" calls; `tests/dashboard-no-ai.test.js` guards the dashboard.
16. **Weakening security to make something work** (CSP, CORS, limits, cookie flags). → Find the specific allowance needed and name it.
17. **Editing an old DB migration, or changing the meaning of saved data.** Real users have data. → New migration; tolerate old shapes.
18. **Treating audit reports or code comments as current truth.** → Verify in code. Report scores are not facts about today.
19. **Refactoring while fixing.** Files are huge (`CardLearningPhase.jsx` ≈ 2000 lines) and tempting. → Smallest change that solves the task. Mention cleanup ideas, do not do them unasked.
20. **Committing junk.** `dev.log`, `Lumo-Karteikarten.txt`, stray images, `*.db`, `.env`. → `git add` named files, never `git add .`.
21. **Pushing or deploying on your own.** A push to `main` triggers CI and can reach users. → Commit and push only when asked.
22. **Reporting "done" without evidence, or hiding a failure.** → Say what you ran and what you saw, including what you could not check.

## 9. Known issues found while reading (as of 2026-11-13, not yet fixed)

Check each still exists before relying on it. Do not fix them unasked, but do not copy the pattern either.

1. Fixed (Dec 2026): „Fortschritt teilen“ reads the saved shape (`projectName`, block `status: 'completed'`, goal `'homework'`) and still accepts `topic`, `completed`, `completionCount`, `'essay'` (`tests/export-report.test.js`).
2. Fixed (Dec 2026): "Nochmal versuchen" and "Neu analysieren" now pass `sprintMode`. A backup import sets `lumo_import_pending` so the next start keeps the imported state (no IDB or server override).
3. Streak logic exists in `App.jsx`, `WelcomeBackScreen`, `DashboardScreen`, `ProjectsScreen` and `server/db.js`. `WelcomeBackScreen` writes the streak on mount.
4. Fixed (Dec 2026): notes are stored per subject and nothing clears them except deleting that subject or the device data (section 2, item 8).
5. Fixed (Dec 2026): each subject keeps its own `goalDate`, `sprintMode`, `learningStyle`. In data saved before that with two or more subjects, only the open subject knows its date; there is no screen to enter one later.
6. The card prompt for mood `bad` says "set `pretest_question` to null", but the schema type is `string`.
7. The reducer writes to `localStorage` in `CONFIRM_MATERIAL` and `RESET_TO_ONBOARDING` (only `lumo_onboarding_done`; the consent key is never removed there).
8. Removed as proven dead (F034): `LumoMascot.css`, `OnboardingScreen2.jsx`, `apiCostEstimate.js`, `PRETEST_SYSTEM`/`pretestSchema`, reducer actions `GO_TO_STEP2`/`BACK_TO_STEP1`, the `.png` mascot files. Still unused but kept on purpose (FSRS, sync, database): the SM-2 `calculateNextReview`/`isDueForReview`/`getDueCards` in `sm2.js`, `getUpcomingCards` in `fsrs.js`, `getLastSyncedAt` in `serverSync.js`, `getOrCreateUser` in `server/db.js`. Prop `blockCount` of `AnalyzingScreen` is never passed (its result branch is unreachable).
9. Users who chose "Nur lokal" have no server identity, so the server-side free-block limit (S-07) cannot apply to them; only the IP rate limit does. Owner decision pending.
10. `syncStreak()` returns an object, but `App.jsx` checks `typeof serverStreak === 'number'`, so the server streak is never written back.
11. On Render Free the filesystem is ephemeral: with `DB_PATH=/tmp` every deploy wipes all server-side state. The server now logs a warning at production start if `DB_PATH` is volatile (`server/dbPath.js`), `render.yaml` holds a commented disk template, and `docs/RENDER-PERSISTENCE.md` has the switch steps and what happens after a wipe (clients re-upload their state; the free-limit counter and server streak restart). Owner decision pending (persistent disk or external database). See README "Deployment (Render)".
12. Note for the design phase, not to be changed now: „gemeistert“ means two things. The dashboard tile counts cards of blocks graded `sicher`; the flashcard end screen counts FSRS status `mastered`.
13. Fixed (Dec 2026): Settings → „Serverdaten löschen“ without consent creates nothing on the server and sets no cookie. The button stays visible on purpose: after „Daten auf diesem Gerät löschen“ the server may still hold data, and this is the way to remove it.

## 10. How to work here

- Read the files you will change, and their callers, before writing. Search for every use of a name before renaming or removing it.
- Do what was asked, nothing more. If you notice something else, say it in one line at the end.
- Ask before anything that deletes data, changes saved-data shape, touches deployment config, adds a dependency, or costs API money at scale.
- Reply to the owner in the language they wrote in. Lead with the result. Plain words, short sentences, no jargon without a half-sentence explanation.
- State uncertainty plainly: "I read it but did not run it" is a useful sentence.

## 11. Checklist before saying a task is done

- [ ] `git status -sb` showed the branch was up to date before I started; only files I meant to change are modified.
- [ ] `npm run build` passes.
- [ ] `npm test` passes.
- [ ] I started the app, walked the changed flow myself, and the browser console and server log show no new errors.
- [ ] Reloaded the page mid-flow: state is still there.
- [ ] Checked at phone width (375px) and with the keyboard open if there is an input.
- [ ] No red, no hard-coded gold, no `100vh`; text on gold is `#1a1206`; it still looks right in dusk mode (`document.documentElement.setAttribute('data-dusk','')`).
- [ ] All new UI text is German, "du", warm, short; effort praise only.
- [ ] Loading, error and empty states exist for anything that waits on the network; no fake success on failure.
- [ ] New state field: added in every place listed in section 7, with a default for old data.
- [ ] New or changed route: validation schema, friendly errors, test added, client and server limits still match.
- [ ] No new dependency, no version bump, no security setting loosened, no secret or user content logged.
- [ ] No extra AI calls were added without the owner knowing.
- [ ] Nothing committed or pushed unless asked. If asked: named files only, conventional message.
- [ ] My report says what changed, what I verified and how, and what I did not verify.
- [ ] If I changed how the project works, I updated this file.
