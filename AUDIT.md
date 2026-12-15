# Homebook audit (Stage 0)

Evidence for [PLAN.md](PLAN.md). Captured 15 Dec 2026 against the Vite dev server at `http://127.0.0.1:5173/homebook-prototype/`, viewports 390×844 (phone) and 1440×900 (desktop). No app code was changed.

Screenshots: [docs/audit/screens](docs/audit/screens).

## What was exercised

Phone and desktop, both a brand-new home (“Audit House”, 100 Test Street) and the labeled demo.

- Onboarding: start a home, try the demo, Get the app.
- Every primary tab: Home, My home, Calendar, Inbox, Visits, People.
- Share, export, backup, search, notifications, review, a bogus route (`#/nope`).
- A provider added in the new home, their book page, their inbox, and the Message link the profile builds.
- A note saved from the new-note form (a later check; the first scripted attempt used the wrong accessible name and did not count).
- Demo packets, Maria’s next visit, Jordan’s thread, Sam’s profile, notification links, the persona sheet, Jordan’s day, week, clients, and payments.
- Desktop grid measured with `getBoundingClientRect` after Try the demo.

The new homes this session could still delete were deleted from Backup. Interrupted runs may have left unreachable “Audit House” rows. They can only be opened with a recovery key this session no longer has.

## Stack, in one place

Vite 6, React 18, React Router 6 hash routes, TypeScript, one CSS file. Leaflet and OpenStreetMap for the day map. Supabase project `homebook-feedback` for household backup and the feedback queue. PWA manifest and a service worker in production. No React Native, no Capacitor. Demo data is `src/data/seed.json`. A real home starts empty and syncs providers, notes (photo bytes stripped), visits, and appointments. Messages, voice clips, packet sends, notifications, and knowledge proposals stay on the device.

## Screenshot index

| File | What it shows |
| --- | --- |
| [mobile-onboarding.png](docs/audit/screens/mobile-onboarding.png) | Get the app sits above the form. Feedback covers “Start my home”. |
| [mobile-empty-home.png](docs/audit/screens/mobile-empty-home.png) | Real home. Header is three rows. Empty-state buttons sit under the tab bar. |
| [mobile-demo-home.png](docs/audit/screens/mobile-demo-home.png) | Demo home. Feedback covers the third visit. |
| [mobile-knowledge.png](docs/audit/screens/mobile-knowledge.png) | Eleven room chips before any note. Feedback covers the filter. |
| [mobile-calendar.png](docs/audit/screens/mobile-calendar.png) | Month grid under the same header. |
| [mobile-inbox.png](docs/audit/screens/mobile-inbox.png) | Demo threads. |
| [mobile-people.png](docs/audit/screens/mobile-people.png) | Four seeded people. |
| [mobile-visits.png](docs/audit/screens/mobile-visits.png) | Visit list. |
| [mobile-book-maria.png](docs/audit/screens/mobile-book-maria.png) | Horizontal day columns. |
| [mobile-book-real.png](docs/audit/screens/mobile-book-real.png) | A provider added in a real home does get a book page. |
| [mobile-share.png](docs/audit/screens/mobile-share.png) | Share form. |
| [mobile-export-real-home.png](docs/audit/screens/mobile-export-real-home.png) | Real home export headed “Alex Chen”. |
| [mobile-broken-message.png](docs/audit/screens/mobile-broken-message.png) | Profile Message link: “That person isn’t in this home.” |
| [mobile-note.png](docs/audit/screens/mobile-note.png) | Lockbox note and photo. |
| [mobile-annotation-toast.png](docs/audit/screens/mobile-annotation-toast.png) | Save annotation. |
| [mobile-notifications.png](docs/audit/screens/mobile-notifications.png) | Demo notifications. |
| [mobile-switch-persona.png](docs/audit/screens/mobile-switch-persona.png) | Persona sheet. |
| [mobile-jordan-today.png](docs/audit/screens/mobile-jordan-today.png) | Title clipped: “December 15” reads “December 1”. |
| [mobile-payments.png](docs/audit/screens/mobile-payments.png) | Request payment reveals a Venmo link. |
| [desktop-onboarding.png](docs/audit/screens/desktop-onboarding.png) | Onboarding on a wide screen, still a single narrow column. |
| [desktop-empty-home.png](docs/audit/screens/desktop-empty-home.png) | Real home. Sidebar and content sit side by side. This layout works. |
| [desktop-demo-home.png](docs/audit/screens/desktop-demo-home.png) | Demo. First screen is only the banner and the sidebar. |
| [desktop-demo-scrolled.png](docs/audit/screens/desktop-demo-scrolled.png) | After scrolling toward the hero, header buttons collide with the nav. |
| [desktop-jordan-today.png](docs/audit/screens/desktop-jordan-today.png) | Same grid failure on the provider shell. |
| [desktop-jordan-week.png](docs/audit/screens/desktop-jordan-week.png) | Week, same shell. |
| [desktop-knowledge.png](docs/audit/screens/desktop-knowledge.png) | Knowledge, demo shell. |
| [desktop-calendar.png](docs/audit/screens/desktop-calendar.png) | Calendar, demo shell. |
| [desktop-inbox.png](docs/audit/screens/desktop-inbox.png) | Inbox, demo shell. |
| [desktop-people.png](docs/audit/screens/desktop-people.png) | People, demo shell. |
| [desktop-book.png](docs/audit/screens/desktop-book.png) | Book Maria, demo shell. |
| [desktop-share.png](docs/audit/screens/desktop-share.png) | Share, demo shell. |
| [desktop-review.png](docs/audit/screens/desktop-review.png) | Reviewer sign-in. |

The desktop demo shots look empty because the page content is not in that viewport. Measurements below.

## Desktop grid failure

`.app` becomes a two-column grid at 960px (`src/styles.css` around the `min-width: 960px` rule). The demo banner is rendered as a sibling before the sidebar (`src/components/Shell.tsx`). It takes grid cell 1. The sidebar takes cell 2. The page is cell 3, which wraps into column 1 on the next row.

Measured on the demo home at 1440×900:

| Element | Position |
| --- | --- |
| `.demo-banner` | 248×900 at (0, 0) |
| `.sidebar` | 1192×900 at (248, 0) |
| `.shell-main` | 248×2181, starting at y = 900 |
| `.hero` | 282×363 at y = 1016, so it is wider than the column it sits in |

The document is 3081px tall. The home, search, Switch persona, and Reset demo data are below the fold, then squeezed into ~248px. Scrolling brings those header buttons up on top of the nav labels. A real home has no banner, so its desktop layout is the intended sidebar plus content. The preview banner (`PREVIEW – ticket …`) is the same kind of sibling and will break the grid the same way.

Jordan’s day on desktop has the same shape: the first screen is the sidebar, not the map.

## Phone layout

No horizontal overflow on the empty home (`scrollWidth` 390). Jordan’s day overflows: `scrollWidth` 480. The title is clipped to “December 1”.

Header tools wrap to a second and third row. On the empty home the bell, Back up, and Get the app sit at about y = 105–149. Switch persona on the demo is in that cluster, 121×36, inside the viewport but under the 44px target. The “Backed up” pill is `display: none` below 960px, so the header does not show sync state. The hero does.

Bottom nav is six items, each about 65×62. Glyphs are text characters (`⌂ ☰ ▦ ✉ ◷ ☺`), not icons. The Feedback tab is `position: fixed` over the content and, on onboarding, over the right half of “Start my home”. On the empty home it covers the “My home” button that sits on the tab bar.

Knowledge puts eleven category chips between the title and the first note.

Small targets counted by the script (width or height under 44, visible): empty home 3, demo home 16, knowledge 37, calendar 27. Star buttons are styled at 32×36 (`src/styles.css`). Header buttons are 36px tall. Faint text `#8d867a` on `#f7f3ec` is contrast 3.26:1. Muted text `#5c564c` on the same background is 6.57:1. White on the green accent is 9.07:1.

## Broken links and dead or misleading actions

Detail and repro steps are the table in [PLAN.md](PLAN.md). Notes that did not make that table:

- Unknown ids show an explanation and are not product bugs: `#/visits/does-not-exist`, `#/providers/sp-nobody`, `#/book/sp-nobody`, `#/messages/thread-nobody`, `#/sp/clients/nobody`, `#/yes/not-a-real-token`, `#/providers/rin-missing/edit`. The copy for a missing route still says “That page isn’t in the demo” on a real home (`src/components/ui.tsx`, `NotFound`).
- `#/sp` while signed into a real home redirects to `/`. `SpGate` in `src/pages/work.tsx` requires `demo` and `persona === 'provider'`.
- Book for a provider added in a real home works. “Book Rin Cleaner” showed five open slots.
- Saving a note works. Title “Towels”, body filled, submit landed on `#/knowledge/kb-…` and toasted “Note saved”.
- Inbox send with no phone number stays in the app and toasts that it was saved. The harness-style sentence also raises “Save this instruction?”.
- Get the app, in this Chromium, opens the install instructions. There is no `beforeinstallprompt` here. The button is not dead.
- Notification links that were followed (`#/visits/visit-maria-alex-c`, `#/messages/thread-lena`) open the right screens.
- Maria’s upcoming visit shows Add to Google Calendar, Open in Google Maps, Message, Mark completed, Request reschedule, and Cancel. Those are real controls in the demo. Reschedule is rendered only when `visit.clientId === ALEX_ID` (`src/pages/visits.tsx`). A real home’s visits use client id `self`, so the button is absent there. That was read from code, not clicked on a real-home visit, because creating one navigates to an `sms:` URL.
- “Who should follow this” writes `providerIds` (`src/pages/knowledge.tsx`, `ProviderAssignment`). Profile instructions use that list (`src/lib/homeNotes.ts`). Packets and Share ignore it and use kind tags (`src/lib/packet.ts`, `splitPacket`). Not click-tested as a pair in this pass.
- Sam’s profile has no Book control. It offers “Open the packet Sam helped build” and “What Sam can see”, both to the dog-walker packet, plus “Read the old thread”. The people list says “See what Sam was given” for every non-bookable provider (`src/pages/people.tsx`).

## Tap counts

| Flow | Taps today | Where the extra taps go |
| --- | --- | --- |
| First saved note | 9 | Five address fields, Start, Open My home, Add the first instruction, Save. Start is partly under Feedback. |
| Book Maria | 5, then leave the app | People, profile, Book, a slot, Ask them to confirm. Confirm sets `window.location` to `sms:` (`src/lib/confirmVisit.ts`). The home’s “Book Maria” link is below the first phone screen. |
| Jordan’s day, phone | 2 | Switch persona, Jordan. The header is already ~200px tall. |
| Jordan’s day, desktop demo | Not on the first screen | Switch persona lives in `.shell-main`, which starts at y = 900. |
| Send a packet | 2 | Share, Send packet. The toast says sent. |
| File the harness line | 3 or 4 | Inbox, Jordan, scroll, Save instruction. The home link to that message is below the fold. |
| Export this home | 1, wrong file | Export. The page is Alex Chen. |

## Haptics and sound

`src/lib/tap.ts` listens for pointerdown and Enter/Space on `button, a, [role="button"], summary, .chip-button, .slot, .cal-day`. Every one of those plays the same 55ms sine/triangle blip at gain 0.03 and calls `navigator.vibrate(8)`. There is no mute, no success/error distinction, and no check of `prefers-reduced-motion` (CSS does honor that for transitions).

This app is a website with a home-screen manifest. The Vibration API works in Chrome on Android. It is not implemented in Safari on iPhone, including a home-screen web app. iOS will also silence Web Audio when the hardware mute switch is on. An 8ms vibration is short enough that some Android devices drop it. There is no Capacitor or React Native bridge, so `UIImpactFeedbackGenerator` is not available unless the app is later wrapped.

Recording has a CSS pulse (`.rec-dot`). That is the only other motion. Pressed controls scale to 0.975 for 90ms.

## Data, security, tests

Synced records are provider, note, visit, appointment (`src/lib/household.ts`, `recordsFromState`). Note payloads clear image `src` and skip bodies over 48KB. Voice is IndexedDB. “Send packet” appends to `sentPackets` in local component state via the store, on this browser only.

Door codes and other notes are plaintext in `localStorage` and in the Supabase row. The recovery link is the only secret (`src/lib/household.ts`). Anyone with the URL can pull the home. That matches the product sentence “There is no account.”

`.env` is tracked. `src/lib/supabaseClient.ts` also falls back to the same publishable key if the env var is missing. A publishable key is meant for the browser. A service-role key must not follow it into the repo. This audit does not repeat the key.

`src/data/seed.json` is the demo: Alex Chen, Maria, Jordan, Sam, Lena, and other map stops. Phones are 555 numbers. Venmo handles are `maria-cleans`, `jordanwalks`, `samwalksnyc`, `lenapiano`. Share pre-fills “Casey Nguyen” (`src/pages/house.tsx`). The provider form’s trade list has no Piano teacher (`TRADES` in `src/lib/types.ts`), so a real home cannot add one. New providers are always `bookable: true` with weekday 9:00–12:00 slots (`src/lib/providers.ts`).

Thread ids for the four seeded people are `thread-maria` and so on. Threads created later are `thread-${providerId}` (`ensureThread` in `src/lib/store.tsx`). The Message buttons build `thread-${id with the first "sp-" removed}` (`src/pages/people.tsx`). Those two schemes only match the seeded ids.

Unit tests cover address, calendar, household merge, inbox, packets, sms, and the ticket pipeline. End-to-end coverage is `e2e/iphone.e2e.ts` on WebKit at 390×844. That file asks for a field labeled “Trade”. The form label is “Service” (`src/pages/providerForm.tsx`). This audit did not re-run that file.

Travel time is haversine times 15 km/h plus 5 minutes (`src/lib/travel.ts`). The map does not call Google. Jordan’s tiles loaded in this environment. The payments and share actions never left the browser except the Venmo URL, which is only revealed, not a completed payment.
