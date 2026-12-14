# Accessibility validation

**Status: automated and local browser checks only.** No physical iOS or Android device,
VoiceOver, TalkBack or NVDA session has been completed. Treat the checklist below as
pending until a person using assistive technology signs it.

## Target

WCAG 2.2 AA for the app shell, with a minimum 56 px interactive target, keyboard
operation, visible focus, zoom to 200 %, and no loss of content when text is enlarged.

## Test matrix

| Environment | Why | Status |
|---|---|---|
| iPhone, Safari, VoiceOver | Primary mobile screen reader | Not run |
| Android, Chrome, TalkBack | Primary mobile screen reader | Not run |
| Windows, Chrome or Edge, NVDA | Desktop screen reader | Not run |
| Windows, Chrome, keyboard only | Focus order and dialogs | Partial, browser automation |
| 320 px viewport, 390 px viewport | Small phone layout | Checked locally |
| 200 % browser zoom | Reflow and clipping | Not run on a physical device |
| Large-text setting | Root font 20.5 px | Checked visually at 320 px |
| Reduced motion | No transitions | CSS rule present, not device-tested |
| Light and dark themes | Contrast and focus ring | Checked visually |

## Protocol

### VoiceOver on iPhone

1. Enable VoiceOver in Settings → Accessibility.
2. Open the app from the home screen. Swipe through the onboarding. Confirm the notice
   and the language chips are announced with their state.
3. Start an episode. Confirm the timer group has a name and the remaining time is
   available without announcing every second.
4. Let the recheck alert appear. Confirm the alert is announced and the stop button is
   reachable.
5. Save an episode. Confirm the summary headings and values read in a useful order.
6. Open History, edit one episode, then delete it. Confirm the dialog title, body and
   buttons are announced.
7. Enable the app lock, reload, and confirm the lock dialog traps focus and the hidden
   main content is not reachable.
8. Open Insights. Confirm the chart has a text alternative and the trend sentence is
   read once, not twice.

### TalkBack on Android

Repeat the VoiceOver steps. Also check the back gesture with a modal open: it must not
dismiss the onboarding or the lock screen. Check that the 56 px targets do not overlap.

### 200 % zoom and large text

1. Set browser zoom to 200 % at 1280 px width.
2. Check home, treatment, history, insights, settings, the PIN dialog and the print
   preview at 320 CSS px equivalent.
3. Confirm no horizontal scrolling except inside a deliberate data table.
4. Confirm no control is clipped and the emergency strip stays readable.
5. Repeat with the in-app large-text setting.

### One-hand use

1. Hold the phone in one hand.
2. Start an episode, log a preset, stop the alarm and save a reading.
3. Confirm the primary actions are in the lower half and the emergency call link is
   reachable with the thumb.

## What was checked locally

- Semantic landmarks, one `h1` per view, focus moved to the view heading.
- All buttons and inputs have accessible names; repeated history actions include the
  episode date.
- `aria-live` for milestone announcements, storage warnings, update notices and toasts.
- Minimum 56 px controls, skip link, visible focus tokens.
- Charts expose `role="img"` plus a visually hidden data table.
- 320 px and 390 px layouts; no horizontal overflow at 320 px.
- PIN lock uses `inert` and `visibility: hidden` on the app shell, so the hidden records
  are not reachable by keyboard or the accessibility tree.
- Print report is hidden on screen and exposed only through `@media print`.

## Open gaps

- VoiceOver and TalkBack have not been run on physical devices.
- The landing page was checked at 320, 390 and 1440 px, including the language selector,
  but not with VoiceOver or TalkBack.
- 200 % browser zoom has not been checked on a physical phone.
- One-hand use has not been observed with a participant.
- Focus return after the lock dialog closes has not been checked with a screen reader.
- The `inert` fallback on older browsers is not tested. If `inert` is unsupported, the
  CSS still hides the shell, but keyboard focus may reach hidden controls.
