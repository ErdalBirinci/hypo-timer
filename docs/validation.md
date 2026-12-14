# Validation plan and status

**Status: human validation has not been completed.** This document is the protocol and
the record of what still needs a real participant, a clinician and a physical device.
Do not mark the app as clinically validated or accessibility-certified from this file.

## What is already checked

- 42 automated tests for units, timer math, the episode model, stats, trend windows,
  backup status, calendar files, import/export and six-language key parity.
- Local browser checks at 320 px and 390 px width, light and dark themes, six language
  packs, onboarding, treatment, recheck, summary, history, insights and settings.
- Keyboard navigation and visible focus on the browser build, plus screen-reader
  friendly landmarks, labels and live regions in the accessibility tree.
- No console errors in the tested flows and no horizontal overflow at 320 px.

These checks do **not** replace the two activities below.

## 1. Moderated user test

### Purpose

Find out whether a person with type 1 diabetes can start, pause, recheck and save an
episode without help, and whether the wording is calm and clear in their language.

### Participants

- 5 to 8 adults with type 1 diabetes who have experienced a low in the last year.
- At least 2 people who use a screen reader or large text.
- At least 2 people who have never used the app.
- Optional: 1 to 2 diabetes nurses or educators as observers, not as instructors.

Do not collect glucose values, names or other health data in the study notes. Use the
synthetic demo state or a test device. Obtain informed consent and say that the app is
not a medical device.

### Tasks, in order

1. Open the app for the first time. Choose your language and acknowledge the notice.
2. Start an episode with a synthetic reading of 62 mg/dL.
3. Log one treatment from a preset and one custom amount.
4. Wait for the recheck prompt. Enter a second synthetic reading.
5. Save the episode with one tag and a short note.
6. Find the saved episode and change its note.
7. Export a JSON backup and find the backup status.
8. Add a recheck to the calendar.
9. Open the trend section and explain in your own words what it does and does not show.
10. Print or save the summary as a PDF.
11. Find the app-lock setting. Do not enable it during the session.
12. Delete one test episode and confirm the backup warning appears when appropriate.

### What to observe

- Time to start the timer; target: under 20 seconds after the first home screen.
- Any tap that needs an explanation from the facilitator.
- Whether the emergency strip is noticed during an active episode.
- Whether the participant reads the over-treatment warning as information, not blame.
- Whether the trend text is read as a cause. Target: participant says it is only a count.
- Whether the participant can recover from a wrong entry without help.
- Any text that feels alarming, shaming or like a dose instruction.

### Exit criteria

- At least 5 of 6 participants complete tasks 2 to 6 without help.
- No participant believes the app calculated or recommended a dose.
- No participant relies on the in-app timer as the only alarm after reading the notice.
- All critical wording issues are fixed and re-tested with at least 2 participants.

### Record template

| Field | Entry |
|---|---|
| Participant code | P01 |
| Language | |
| Device / browser | |
| Screen reader or large text | |
| Tasks completed without help | / 12 |
| Time to start timer | |
| Confusing labels | |
| Safety misunderstanding | |
| Quote (no health data) | |

## 2. Six-language clinical wording review

### Reviewer profile

One fluent speaker per language who also knows diabetes terminology, or a translator
paired with a diabetes educator. The reviewer must not be the person who wrote the
translation if possible.

### High-risk strings to review first

- `onboarding.*` and `common.notMedicalDevice`
- `emergency.*`
- `overTreat.*`
- `settings.thresholdHint`, `settings.targetHint`, `settings.waitHint`, `settings.marginHint`
- `calendar.eventTitle`, `calendar.eventBody`
- `insights.*`
- `report.disclaimer`
- `lock.limitation`
- `resolved.remind*`

### Checklist for each language

- [ ] No wording suggests an insulin dose or a treatment amount.
- [ ] “Low”, “recheck”, “over-treated” and “emergency services” use the local clinical term.
- [ ] The emergency instruction is clear and does not delay calling emergency services.
- [ ] The app never claims to replace a care plan or a medical device.
- [ ] Placeholders and numbers read naturally (`{n}`, `{date}`, `{zone}`, `{offset}`).
- [ ] Decimal separators and dates match the locale.
- [ ] The tone is calm, direct and non-judgmental.
- [ ] A fluent speaker can read every sentence once and explain it back.
- [ ] The reviewer signs the table below.

### Sign-off

| Language | Reviewer | Date | Result | Notes |
|---|---|---|---|---|
| English | Pending | | | |
| Türkçe | Pending | | | |
| Español | Pending | | | |
| Deutsch | Pending | | | |
| Français | Pending | | | |
| Português | Pending | | | |

## Open gaps

- No moderated session with a person who has diabetes has been run.
- No clinician has signed off the six language packs.
- The six landing page translations have key and markup parity, but no clinician or
  native-speaking health writer has reviewed them.
- No VoiceOver or TalkBack session has been run on a physical iPhone or Android phone.
- The print layout has been checked in the browser print stylesheet, not on a clinic printer.
- The `.ics` file has been checked for structure and escaping, not imported into every
  calendar app. Test Apple Calendar, Google Calendar and Outlook before release.
