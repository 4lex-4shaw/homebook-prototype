# PR #207 phone-frame overflow sweep

Verification only. Application code was not changed. PR #207 was not modified.

## Builds and method

| Item | Value |
|---|---|
| PR branch | `cursor/fix-v3-e2e-bugs-cae8` at `aace778` |
| Main | `f082630` |
| Widths | 375, 390, 402, 430 CSS px |
| Engines | Chromium and WebKit, iPhone user agent, mobile emulation, deviceScaleFactor 2 (Chromium) / 3 (WebKit) |
| Safe area | Headless `env(safe-area-inset-*)` resolved to 0. Extra iPhone-like padding (59 / 0 / 34 / 0) was injected. |
| Home | New test home **77 HB Phone Test** |
| Accounts | New owner, co-owner, and provider accounts created for this sweep only |
| Measure | `document`/`body` `scrollWidth` vs `clientWidth`, plus every visible element whose bounding box crossed the left or right viewport edge |

`.app { overflow: hidden }` on phone layouts often keeps `scrollWidth === clientWidth` even when a child extends past the edge. Those clipped spills are listed.

## Verdict

The signed-in phone frame still spills on both main and the PR. The PR author checked welcome, sign-in, and sign-up only. Welcome already fit. The remaining signed-in spills are:

1. **Fixed by the PR:** co-owner People rows. On main the **Remove** / **Leave home** buttons extend about 65 px past the right edge at every tested width, in Chromium and WebKit. On the PR the row wraps and the button stays inside.
2. **Still overflowing on the PR:** password Show/Hide at 375 px in WebKit; inbox time at 375 px in Chromium; Book and provider Schedule day columns past the right edge at every width; provider Today map tiles whose layout boxes extend far past the right edge (clipped by the map).

Document-level horizontal scroll (`scrollWidth > clientWidth`) appeared only on main WebKit at 375 px for sign-in password and reset password. The PR still has the Show/Hide button past the right edge on those two screens in WebKit, but `overflow-x: hidden` keeps document `scrollWidth` at 375.

## Overflow table

“PR” and “main” cells list widths and engines where overflow was found. Empty means no overflow at 375 / 390 / 402 / 430 on either engine.

| Screen | Persona | PR | main | Offending elements |
|---|---|---|---|---|
| Sign in, password form | signed-out | 375 WebKit | 375 WebKit | `button.password-toggle` (Show), `div.password-field`. Main also grows document scrollWidth to 387. |
| Reset password | signed-out | 375 WebKit | 375 WebKit | `button.password-toggle` (Hide), `div.password-field`. Main document scrollWidth 380. |
| People, Co-owners tab | owner | none | 375, 390, 402, 430 Chromium and WebKit | `button` **Remove**, right edge 439.7 at 375 and 494.7 at 430 |
| People, Co-owners tab | co-owner | none | 375, 390, 402, 430 Chromium and WebKit | `button` **Leave home**, right edge 440.3 at 375 |
| Co-owner Remove overlay attempt | owner | none | 375, 390, 402, 430 Chromium and WebKit | After the clipped Remove control was activated, the people directory shifted left (`left: -49`) |
| Co-owner Leave overlay attempt | co-owner | none | 375, 390, 402, 430 Chromium and WebKit | **Leave home** still past the right edge |
| Inbox list | owner, co-owner, provider | 375 Chromium | 375 Chromium | `span.v3-inbox-time` right edge 376.7 |
| Book provider | owner, co-owner | 375, 390, 402, 430 Chromium and WebKit | 375, 390, 402, 430 Chromium and WebKit | `section.day-col` and slot buttons; later day columns sit past the right edge inside the horizontal day strip |
| Provider Schedule | provider | 375, 390, 402, 430 Chromium and WebKit | 375, 390, 402, 430 Chromium and WebKit | `section.day-col` in the week strip |
| Provider Today | provider | 375, 390, 402, 430 Chromium and WebKit | 375, 390, 402, 430 Chromium and WebKit | `div.leaflet-tile-container` layout box extends to about x=1634; map clips visually |
| Provider Running low sheet | provider | 375, 390, 402, 430 Chromium and WebKit | 375, 390, 402, 430 Chromium and WebKit | Same Leaflet tile boxes behind the sheet |

Welcome, role picker, sign-up, scan, invite, QR, settings, wallet, visit detail, chat thread, house tabs, and the other measured routes did not overflow.

## What the PR changed for layout

On main, the co-owner row keeps the action button on one line, so **Remove** is clipped. The PR wraps `.co-owner-row` and `.co-owner-actions`, and the 375 px PR screenshot shows **Remove** fully on screen.

The PR also sets `html, body, #root { overflow-x: hidden }` and `max-width: 100%`. That hides document-level scrolling. It does not pull the WebKit password toggle back inside 375 px, and it does not change the Book / Schedule day strips or Leaflet tile boxes.

## Screenshots

Overflowing screens are under `screenshots/`. Comparison shots of the PR co-owner screen, which no longer overflows:

- `screenshots/pr/chromium/375/owner-people_tab_coowners-fit.png`
- `screenshots/pr/chromium/430/owner-people_tab_coowners-fit.png`

Main co-owner spill:

- `screenshots/main/chromium/375/owner-people_tab_coowners.png`
- `screenshots/main/webkit/375/coowner-people_tab_coowners.png`
- `screenshots/main/chromium/375/owner-owner-coowner-remove.png`

Other examples:

- `screenshots/pr/webkit/375/signed-out-signin-password.png`
- `screenshots/main/webkit/375/signed-out-signin-password.png`
- `screenshots/pr/chromium/375/owner-book_sp-hbphoneclean-my0d3zfj.png`
- `screenshots/pr/chromium/430/owner-book_sp-hbphoneclean-my0d3zfj.png`
- `screenshots/pr/chromium/375/provider-sp.png`
- `screenshots/pr/chromium/375/owner-messages.png`

## Coverage

Measured for owner and co-owner: Today, House tabs, print, People, invite sheet, Inbox, thread, propose time, Wallet, Schedule, Settings, notifications, profile, household, home profile, photo, invite hub, invite QR, co-owner QR, scan, visibility, vendor pass, emergency, new note, dictate, proposals, search, add/edit/remove provider, join requests, backup, feedback, notify settings, referrals, annotate, walkthrough, voice message, confirm/reschedule/cancel visit, clock-out, invoice draft, receipt scan, payout gate, invoice push, cancel fee, add home, packets, visits, visit detail, Book, and the listed overlays.

Measured for provider: Today, Schedule, Homes, client, Wallet, profile, Inbox, thread, visit, settings, notifications, scan, emergency, receipt scan, clock-out, invoice draft, payout gate, and Running low.

Signed-out: welcome, role picker, owner and provider sign-up, sign-in, password sign-in, scan, invite, helper invite, co-owner invite, reset/set password, recover, missing pass, missing confirm link, review, not found.

Raw measurements: `results/pr-chromium-all.json`, `results/pr-webkit-all.json`, `results/main-chromium-all.json`, `results/main-webkit-all.json`.

## Not tested

- A physical iPhone 17, native iOS/Android shells, or Safari on device
- Landscape, keyboard-open, or Dynamic Type / larger text
- Live camera QR scan, real push, Venmo/Zelle handoff
- Invoice detail / pay / paid screens: this home had no invoice records
- Note detail: the seeded note did not appear as a discoverable `/knowledge/:id` link
- Signed-in `/review` as an admin
- Wallet invoice rows and payment sheets that need a real invoice
- Other agents’ homes `77 HB Test Lane` and `77 HB Joint Test`, and the owner’s real accounts

## Test data

Home address used: `77 HB Phone Test, 770 Phone Frame Street, Brooklyn, NY 11201`. Provider `HB Phone Cleaner`, co-owner `HB Phone Co-owner`, visit `visit-wb9x84cqt`, thread `thread-sp-hbphoneclean-my0d3zfj`. Credentials are not stored in this branch.
