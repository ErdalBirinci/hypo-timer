<div align="center">
  <img src="icons/icon.svg" width="88" height="88" alt="Hypo Timer app icon">
  <h1>Hypo Timer</h1>
  <p><strong>A calm, offline guide for the first minutes of a low.</strong><br>
  Log the carbs. Start the wait timer. Recheck. Keep the episode for your care team.</p>
  <p>
    <a href="https://erdalbirinci.github.io/hypo-timer/"><img src="https://img.shields.io/badge/Open_the_app-GitHub_Pages-0F766E?style=for-the-badge&logo=github&logoColor=white" alt="Open Hypo Timer on GitHub Pages"></a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/tests-38%2F38-2E7D5B?style=flat-square" alt="38 of 38 tests pass">
    <img src="https://img.shields.io/badge/languages-6-0F766E?style=flat-square" alt="Six languages">
    <img src="https://img.shields.io/badge/offline-PWA-0F766E?style=flat-square" alt="Offline PWA">
    <img src="https://img.shields.io/badge/data-stays_on_device-2E7D5B?style=flat-square" alt="Data stays on the device">
  </p>
  <p><sub>English · Türkçe · Español · Deutsch · Français · Português</sub></p>
</div>

> [!IMPORTANT]
> **Hypo Timer is a logging and timing tool, not a medical device.** It never calculates or suggests insulin doses or treatment amounts. The defaults are only a starting point. Confirm your plan with your diabetes care team.

## See it in action

<p align="center"><sub>Synthetic demo data. Every screen below works offline.</sub></p>

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/screenshots/home.png" width="250" alt="Home screen with a large start button and the last episode summary"><br><sub><b>Home</b><br>Two taps to a running timer.</sub></td>
    <td align="center" width="33%"><img src="docs/screenshots/treating.png" width="250" alt="Treatment screen with a large countdown ring and a one-tap carb log"><br><sub><b>Treatment</b><br>A timer you can see from across the room.</sub></td>
    <td align="center" width="33%"><img src="docs/screenshots/recheck.png" width="250" alt="Recheck screen with a large glucose keypad and a calm prompt"><br><sub><b>Recheck</b><br>A calm prompt to measure again.</sub></td>
  </tr>
  <tr>
    <td align="center" width="33%"><img src="docs/screenshots/still-low.png" width="250" alt="Still low screen with repeat treatment and finish episode buttons"><br><sub><b>Still low</b><br>The next step is always clear.</sub></td>
    <td align="center" width="33%"><img src="docs/screenshots/summary.png" width="250" alt="Episode summary with recovery time, carbs, readings and notes"><br><sub><b>Summary</b><br>A record you can save for your care team.</sub></td>
    <td align="center" width="33%"><img src="docs/screenshots/history.png" width="250" alt="History screen with saved episodes, tags, notes and actions"><br><sub><b>History</b><br>Episodes, notes and tags in one place.</sub></td>
  </tr>
  <tr>
    <td align="center" width="33%"><img src="docs/screenshots/insights.png" width="250" alt="Insights screen with weekly episode chart and common tags"><br><sub><b>Insights</b><br>Patterns from the last eight weeks.</sub></td>
    <td align="center" width="33%"><img src="docs/screenshots/settings.png" width="250" alt="Settings screen with language, units and safety thresholds"><br><sub><b>Settings</b><br>Your thresholds, units and language.</sub></td>
    <td align="center" width="33%"><img src="docs/screenshots/onboarding.png" width="250" alt="Onboarding screen with six language choices and the safety notice"><br><sub><b>Onboarding</b><br>Six languages. Safety first.</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/home-light.png" width="300" alt="Hypo Timer home screen in the light theme"><br>
  <sub><b>Light theme</b> · System, light and dark themes are included.</sub>
</p>

## What it is

Hypo Timer is a small, installable guide for the first minutes of a low glucose reading (hypoglycemia) with type 1 diabetes. It does three things well: log what you took, keep the wait timer visible, and prompt a calm recheck. The episode stays on your device as a clear record for your care team.

- **No account. No analytics. No network requests after the app shell loads.**
- **English is the default. Turkish, Spanish, German, French and Portuguese are included.**
- **No build step. No npm. No third-party scripts or fonts.**

<p align="center"><a href="#features">Features</a> · <a href="#safety-and-scope">Safety</a> · <a href="#privacy">Privacy</a> · <a href="#tests">Tests</a> · <a href="#live-deployment">Deploy</a></p>

---

## Features

- **Two taps to a running timer.** Home → “I'm treating a low” → “Start now”.
- **Optional starting glucose** with a large numeric keypad, in mg/dL or mmol/L.
- **State machine with persistence:** IDLE → TREATING → RECHECK → (REPEAT → TREATING) or RESOLVED → IDLE. A reload, app close or phone lock does not lose an active episode.
- **Timestamp-based countdown** (`Date.now()` + stored end time), recalculated every tick and on `visibilitychange`. No interval counting.
- **Circular progress ring**, huge MM:SS timer, screen wake lock, milestone announcements at start, 5 minutes, 1 minute and end.
- **Carb logger:** one-tap presets (editable), custom grams, running cycle and episode totals, undo, and an over-treatment guard that asks for a second tap.
- **Timer end alert:** repeating Web Audio beep pattern, vibration pattern, and a system notification through the service worker when permission is granted. Stops only when dismissed.
- **Recheck screen:** unit-aware keypad, plausibility validation 20–600 mg/dL, “Still low” repeat flow, and a skip option with neutral copy.
- **Episode summary:** cycles, total carbs, readings, lowest value, duration, over-treated badge, note, tags, and an optional 30/60-minute recheck reminder with the same alarm.
- **History:** edit and delete episodes, JSON export/import with schema validation, CSV export for a clinician, delete all data with confirmation.
- **Insights:** saved episodes, episodes per week (8 weeks), average carbs per episode, over-treated percentage, average time to recovery, most common tags. Charts are hand-drawn SVG.
- **Settings:** language, units, low threshold, grams per treatment, wait minutes, over-treatment margin, preset editor, sound, vibration, notifications, emergency number, theme, large text, reset.
- **Offline PWA:** cache-first service worker, versioned cache, old cache cleanup, manifest and maskable icons.
- **Accessibility:** semantic landmarks, 56 px minimum controls, visible focus, keyboard operation, `aria-live` announcements for milestones and alerts, reduced-motion support, light/dark/high-contrast token sets, large-text mode.

---

## Safety and scope

- The app **never** calculates an insulin dose and **never** invents a treatment amount.
- Every clinical value is user-configured. The defaults are only a starting point:

| Setting | Default |
|---|---|
| Low threshold | 70 mg/dL / 3.9 mmol/L |
| Carb target per treatment | 15 g |
| Wait before recheck | 15 minutes (accepted 10–20) |
| Over-treatment margin | 1.5× the target (warning only, never a block) |
| Emergency number | 112 (configurable) |

- **Defaults only. Confirm with your diabetes care team.**
- During an active episode a red emergency strip is always visible: *“Can't swallow, confused, seizure or unconscious? Call emergency services (112) or use glucagon per your plan.”* It contains a `tel:` link.
- The first launch shows a disclaimer that must be acknowledged once.
- Copy is calm and non-judgmental. There is no “good” or “bad” reading, only information.

---

## Privacy

- No accounts, no analytics, no telemetry, no ads, no third-party scripts, no external fonts.
- No network requests after the app shell loads. The CSP meta tag sets `connect-src 'none'`.
- All data stays on the device in `localStorage` under `hypotimer.state.v1`, read and written through a guarded wrapper with an in-memory fallback.
- If storage is blocked, full, or unreadable, the app keeps working and shows a dismissible warning bar. The bar also warns when another tab changes the same storage, because the last writer wins.
- Export and import are manual, local file operations. Nothing is uploaded.
- Clearing site data or uninstalling the PWA deletes the history. Export a JSON backup first if the data matters to you.

Data stored: settings, saved episodes (readings, carbs, tags, notes, timestamps), an optional reminder timestamp, and an onboarding flag. Nothing else.

---

## Project files

```
index.html                  app shell, views, CSP, PWA meta tags
styles.css                  design system, layout, dark theme, large text
core.js                     pure logic: units, timer math, episode model, stats, import/export
i18n.js                     all language strings and the language registry
storage.js                  guarded localStorage wrapper with memory fallback
audio.js                    Web Audio alarm, vibration, notifications, wake lock
ui.js                       dialog, toast, numeric keypad, SVG charts
app.js                      store, state machine, timer engine, views, events
manifest.json               installable PWA manifest
sw.js                       cache-first service worker, versioned cache
icons/icon.svg              standard SVG icon source
icons/icon-maskable.svg     maskable SVG source (safe zone respected)
icons/*.png                 exported 192/512, maskable 192/512, apple 180, badge 96
icons/generate-icons.mjs    dev-only, dependency-free PNG exporter
tests.html                  browser test runner
tests.js                    self-tests for the pure functions
docs/screenshots/           README gallery (synthetic demo data)
.nojekyll                   keep GitHub Pages static
.gitignore                  local tool and OS files
README.md                   this file
```

No build step. No npm. Upload the folder as-is.

---

## Run locally

Service workers and installation need `https://` or `localhost`. Opening `index.html` with `file://` runs the UI but not the service worker.

```bash
# from the project folder
python3 -m http.server 8000
# then open http://localhost:8000/
```

Any static server works. Run the self-tests at `http://localhost:8000/tests.html`, or open DevTools on the app and call `runHypoTimerTests()`.

---

## Live deployment

Hypo Timer is live at **https://erdalbirinci.github.io/hypo-timer/**.

It is served from the `main` branch at the repository root with GitHub Pages. The app uses only relative URLs, so it works from the `/hypo-timer/` subpath. The empty `.nojekyll` file stops GitHub from processing the static files with Jekyll.

### Deploy your own copy

1. Fork this repository or create an empty public repository.
2. Push the project files to `main`.
3. Open **Settings → Pages**.
4. Choose **Deploy from a branch**, branch `main`, folder `/ (root)`, then **Save**.
5. Wait for the deployment, then open `https://<user>.github.io/<repo>/`.

No build step or Actions workflow is required. This works from a subfolder because all links are relative (`./`, `icons/...`, `styles.css`, `sw.js`), the service worker scope is its own folder, and the start URL is `./`.

When you change any cached file, bump `CACHE_VERSION` in `sw.js` (for example `hypotimer-v2`). Users then get the new shell on the next visit after the service worker activates. Close all app tabs and reopen twice to be sure.

---

## Install on Android

1. Open [erdalbirinci.github.io/hypo-timer](https://erdalbirinci.github.io/hypo-timer/) in Chrome (HTTPS).
2. Use the **⋮** menu → **Add to Home screen** / **Install app**, or the install icon in the address bar.
3. Confirm. The app opens in standalone mode with its own icon.
4. Open it once while online so the service worker caches the shell, then test in airplane mode.

Chrome requires a valid manifest, 192 px and 512 px icons, a start URL in scope, HTTPS and a registered service worker. All are included.

## Install on iOS / iPadOS

1. Open [erdalbirinci.github.io/hypo-timer](https://erdalbirinci.github.io/hypo-timer/) in **Safari** (not another browser).
2. Tap **Share** → **Add to Home Screen**.
3. Confirm. iOS uses `icons/apple-touch-icon-180.png`.
4. Open the app from the home screen at least once while online.

iOS notes:

- Web push and the Notification API are limited and depend on the iOS version. Hypo Timer only uses local notifications, and they may not appear on iOS at all. Treat the on-screen timer as the primary alert.
- Vibration is not available in Safari on iOS.
- The Screen Wake Lock API needs a recent iOS version; otherwise keep the screen on manually.
- iOS may evict site storage after long periods without use. Export a JSON backup if the history matters.

---

## Icons

The repo already contains the exported PNGs. Both SVG sources are included:

- `icons/icon.svg` — standard icon, teal background, cream clock ring and droplet.
- `icons/icon-maskable.svg` — maskable version with the glyph inside the 80 % safe zone.

Required exports if you redesign them:

| File | Size | Purpose |
|---|---|---|
| `icons/icon-192.png` | 192×192 | manifest `any` |
| `icons/icon-512.png` | 512×512 | manifest `any`, splash |
| `icons/maskable-192.png` | 192×192 | manifest `maskable` |
| `icons/maskable-512.png` | 512×512 | manifest `maskable` |
| `icons/apple-touch-icon-180.png` | 180×180 | iOS home screen |
| `icons/icon-96.png` | 96×96 | transparent white badge for notifications |

How to export:

1. Open the SVG in Inkscape, Figma, Illustrator or any SVG-capable editor.
2. Set the document size to 512×512 and export PNG at 512 px and 192 px.
3. For the maskable file, keep all meaningful content inside the central 80 % circle. Do not add rounded corners; the platform applies the mask.
4. For iOS, export a 180×180 PNG **without transparency** (iOS composites transparency onto black).
5. For the badge, use a white silhouette on a transparent background.
6. Or regenerate everything with the bundled script (Node 18+):

```bash
node icons/generate-icons.mjs
```

The script draws the same geometry as the SVGs with 4× supersampling and encodes PNG with `zlib`. It is a development tool only; the app does not need it.

---

## How the timer and alerts really behave

- The active cycle stores `endsAt = now + waitMinutes × 60 000`. Every 250 ms the app computes `remaining = endsAt - Date.now()`. Reloading during a cycle therefore shows the correct remaining time, not a restarted timer.
- If the device clock moves **backwards**, remaining time is clamped to the cycle length so the timer cannot grow. If the clock jumps forward past the end, the app moves to RECHECK immediately.
- Screen Wake Lock is requested while the timer runs and re-requested when the page becomes visible again. Unsupported browsers are ignored silently.
- The alarm repeats every 7 seconds with a two-tone beep pattern, a vibration pattern, and a notification (if permission was granted). It stops when you tap **Stop alert**, save a reading, repeat, skip or finish. Browsers cannot guarantee an alarm when the app is closed, the tab is discarded, the device is in silent mode / Do Not Disturb, or the audio context was never unlocked by a user gesture. **Keep the app open and the screen on.**
- No push server is used, so there are no background alarms after the app is closed.

---

## Settings and episodes

- The low threshold, carb target, wait time and over-treatment margin are copied into an episode when it starts. Changing them during an episode does not rewrite the episode's clinical context.
- Units are a display choice. Readings are stored canonically in mg/dL using `1 mmol/L = 18.016 mg/dL`; switching units mid-episode converts every displayed value.
- Presets are grams plus a label; an empty label falls back to the built-in translation. Up to 8 presets.
- Over-treatment is a **warning**, never a lock: the entry is logged after a confirm tap.
- “Delete all data” resets episodes and settings, keeps the onboarding acknowledgement, and clears the stored state before writing fresh defaults.
- Import merges episodes (IDs are de-duplicated) and **replaces settings** with the file's settings. The confirmation dialog says so.
- CSV notes and labels that start with `=`, `+`, `-` or `@` are prefixed with an apostrophe, so a spreadsheet cannot execute them as formulas.

### JSON shape (version 1)

```json
{
  "app": "hypotimer",
  "version": 1,
  "exportedAt": "2026-12-14T18:00:00.000Z",
  "settings": { "lang": "tr", "units": "mg/dL", "lowThresholdMgdl": 70, "...": "..." },
  "episodes": [
    {
      "id": "uuid",
      "startedAt": 1765730000000,
      "endedAt": 1765732700000,
      "lowThresholdMgdl": 70,
      "targetGrams": 15,
      "waitMinutes": 15,
      "overMargin": 1.5,
      "cycles": [
        {
          "index": 1,
          "startedAt": 1765730000000,
          "endsAt": 1765730900000,
          "carbs": [{ "id": "c1", "grams": 4, "name": "Glucose tablet", "at": 1765730100000 }],
          "overTreated": false
        }
      ],
      "readings": [{ "at": 1765730000000, "mgdl": 62, "source": "start" }],
      "tags": ["night"],
      "note": ""
    }
  ]
}
```

Import accepts this object or a bare array of episodes. It rejects unknown app markers, newer schema versions, files without a valid episode, and non-JSON input. Invalid readings are dropped, tags are filtered to the five allowed values, notes are capped at 1000 characters, and cycle over-treatment is recomputed.

---

## Accessibility details

- Semantic landmarks: header, nav, main, sections, headings. Each view has an `h1` that receives focus on navigation.
- Every control has a visible `:focus-visible` outline. The keypad is keyboard operable and the backspace key has a label.
- Timer milestones are announced through a polite live region at start, 5 minutes, 1 minute and end — not every second.
- The alarm banner uses `role="alert"`; the over-treatment warning uses a polite status region.
- Minimum interactive height is 56 px for buttons, keypad keys, inputs, chips and emergency call.
- Touch targets sit low on the screen; the main “I'm treating a low” action is 96 px tall.
- `prefers-reduced-motion` removes transitions. `prefers-color-scheme` drives the auto theme; light and dark tokens both keep text above WCAG AA contrast.
- Large-text mode scales the root font to 20.5 px.
- Charts expose `role="img"` with a summary label and are followed by a visually hidden data table with the same week and tag values.
- History edit and delete buttons include the episode date in their accessible name, so repeated buttons are distinguishable.
- The timer is exposed as a named group with readable remaining time; milestones are announced, not every tick.

---

## Languages

English is the default. Six packs ship: English, Türkçe, Español, Deutsch, Français and Português. A saved language choice is kept for returning users. Each pack has the same 266 keys and placeholders.

Adding a language needs no UI or state-machine changes:

1. Add one dictionary block to `i18n.js` with the same keys and placeholders as English.
2. Add one entry to `LANGUAGES` with `code`, native `label`, `locale`, `decimalComma` and `dir`.
3. Run `tests.html`. The parity test fails if a key, value or placeholder is missing.
4. Review the medical and safety copy with a fluent speaker before release.

The language selector, onboarding choices, date formatting, decimal separator and text direction then use the registry automatically. Unsupported or incomplete language codes fall back to English.

---

## Tests

Open `tests.html` after starting a local server, or open the console on the app and run:

```js
runHypoTimerTests()
```

The runner returns `{ total, passed, failed, results }` and prints failures in the page. Coverage:

- Unit conversion both ways, mmoL rounding, parsing, plausibility boundaries.
- Timer formatting, remaining-time clamping, progress, clock-back servo, milestones.
- State-machine transitions, including the forbidden ones.
- Episode creation, carbs, totals, undo (including across cycles), repeat cycles, readings, lowest value, duration, summaries.
- Stats buckets, averages, over-treated percentage, tag ranking, empty input.
- Settings sanitising: ranges, units fallback, presets, emergency number.
- Import validation: bad shapes, newer versions, duplicate/invalid entries, tags, notes, recomputed over-treatment, arrays.
- CSV escaping, BOM, empty export, and formula-injection neutralisation.
- Storage reads: missing, unreadable and valid values, plus the fallback path.
- Full key and placeholder parity for every registered language.
- Six-language registry, native labels, locale and decimal-comma flags.
- English default, regional language-code normalization and English fallback.
- Sample translations for Spanish, German, French and Portuguese.

---

## Known limitations

- **No background alarms.** When the app is closed or the OS suspends it, nothing rings. Notifications are best-effort while the app is alive. Silent mode and Do Not Disturb mute sound and vibration.
- **iOS:** notifications, vibration and wake lock are limited by version. Installed PWAs can still be evicted by the OS. Web Push is not used.
- **Local-only data:** no sync, no multi-device history, no recovery after clearing site data.
- **Clock changes:** best-effort handling. A large manual clock change during a cycle is clamped, but no app can fully repair a wrong system clock.
- **Single tab assumption:** two tabs editing the same storage at once can overwrite each other. The last writer wins. The app now shows a warning when another tab writes, but it does not merge tabs.
- **Import replaces settings** from the file (episodes are merged).
- **No insulin or dose calculation, by design.** The app does not know your insulin, food, or clinical plan.
- **Browser audio policies** can block the first sound until a user gesture has unlocked audio. The alarm banner and vibration remain.
- **Service worker updates** are cache-first by design; bump `CACHE_VERSION` for each release.

---

## Manual QA checklist

Run on a phone and on a desktop browser.

**First run**
- [ ] First launch shows onboarding in English with the disclaimer checkbox.
- [ ] The accept button stays disabled until the checkbox is on.
- [ ] Switching to any language updates the onboarding copy immediately.
- [ ] Accepting shows Home. Reloading skips onboarding.

**Two-tap start**
- [ ] Home → “I’m treating a low” → “Start now” starts a 15:00 timer.
- [ ] Two taps is the whole path.

**Live timer**
- [ ] Timer counts down, ring drains smoothly.
- [ ] Milestone announcements appear in the live region at start, 5 min, 1 min, end.
- [ ] Reload in the middle of a cycle: the remaining time is correct, not restarted.
- [ ] Lock the phone for 2 minutes, unlock: the displayed time has moved by the real elapsed time.
- [ ] Change the device clock backwards: remaining time does not increase past the cycle length.
- [ ] Screen stays awake while the timer runs on a supported browser.

**Carbs**
- [ ] Each preset logs with one tap; totals update.
- [ ] Custom grams accepts comma and dot decimals; invalid values show a calm error.
- [ ] Undo removes the last entry, including after a new cycle.
- [ ] Logging past target × margin shows the amber warning and asks for a confirm tap.
- [ ] Cancelling the confirmation does not log.
- [ ] Double-tapping a preset quickly does not log twice.

**Timer end / recheck**
- [ ] At 00:00 the alarm starts (sound + vibration + notification if granted) and the recheck screen appears.
- [ ] The alarm keeps repeating until “Stop alert” or another recheck action.
- [ ] Entering a value below the threshold shows “Still low” with Repeat.
- [ ] Repeat starts cycle 2 with a fresh timer and keeps episode totals.
- [ ] Entering a value at or above the threshold opens the summary.
- [ ] Values outside 20–600 mg/dL are rejected with a readable message.
- [ ] “I can't measure now” shows the neutral note and finishing still works.
- [ ] Reloading while in recheck shows the recheck screen and the episode is intact.

**Summary and history**
- [ ] Summary shows cycles, total carbs, lowest reading, all readings and duration.
- [ ] Saving stores exactly one episode.
- [ ] Saving twice quickly does not duplicate.
- [ ] Tags and note persist after reload.
- [ ] History is newest first; edit and delete work.
- [ ] The 30/60-minute reminder shows a banner, fires an alarm, and clears after dismissal.
- [ ] Statistics update after saving or deleting.

**Units and language**
- [ ] Switching mg/dL → mmol/L changes the threshold field, keypad, readings and history.
- [ ] Switching units mid-episode keeps the same underlying readings and threshold.
- [ ] Switching among all six languages updates every visible string, including dialogs and charts.
- [ ] Decimal separator is a comma in Turkish, Spanish, German, French and Portuguese keypad display; English uses a point.
- [ ] Long German and French labels wrap at 320 px and do not cover controls.
- [ ] The emergency strip keeps the selected emergency number in every language.

**Data**
- [ ] Export JSON downloads, import of that file reports the same episode count.
- [ ] Import merges without duplicates and applies the file's settings after confirmation.
- [ ] Bad JSON, an empty object, and a newer version each show a clear error.
- [ ] CSV opens in a spreadsheet with Turkish characters intact (UTF-8 BOM).
- [ ] Delete one episode, then Delete all data (both ask first).

**Offline and install**
- [ ] After one online visit, airplane mode still loads the app and all views.
- [ ] Chrome offers install; the installed app opens standalone with the right icon.
- [ ] iOS Safari “Add to Home Screen” uses the touch icon.
- [ ] A new service worker version replaces the old cache (check DevTools → Application → Cache Storage).

**Accessibility**
- [ ] Tab through Home, keypad, presets, recheck and settings; focus is always visible.
- [ ] Escape closes dialogs; focus returns sensibly.
- [ ] Screen reader announces the emergency strip when it appears and timer milestones.
- [ ] Dark theme, auto theme and large-text mode are readable.
- [ ] 200 % browser zoom does not clip the timer or keypad.

**Resilience**
- [ ] Corrupted `hypotimer.state.v1` value opens onboarding with defaults instead of crashing, and the warning bar explains the reset.
- [ ] A full storage quota shows the storage warning and the app keeps running.
- [ ] Opening the app in a second tab warns in the first tab after the second one saves.
- [ ] Private mode / blocked storage shows the storage warning and keeps working in memory.
- [ ] Denied notification permission shows a clear status, with no repeated prompts.

---

## Design decisions (assumptions)

- One-page app with a single state machine and a single persisted state blob keeps reload recovery and import/export simple.
- Clinical values are snapshotted per episode; units and language are presentation only.
- The emergency number defaults to 112 (Turkey/EU). It is configurable for other regions.
- The alarm stops on any deliberate recheck action to avoid punishing a user who is already doing the right thing.
- “Delete all data” keeps the onboarding acknowledgement, because the safety notice should not disappear just because the history was cleared.
- Only five fixed tags are used so the statistics stay comparable; notes remain free text.
