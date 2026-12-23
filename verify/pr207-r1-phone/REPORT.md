# PR #207 round 1 phone-frame overflow sweep

Verification only. Application code was not changed. No pull request was opened.

## Builds and method

| Item | Value |
|---|---|
| Combined branch | `fix/pr207-r1-combined` at `9ff8034` |
| Includes | `fix/pr207-r1-phone` (`efc844f`, merged in `0c97e9d`) |
| Widths | 375, 390, 402, 430 CSS px |
| Engines | Chromium and WebKit, iPhone user agent, mobile emulation, deviceScaleFactor 2 (Chromium) / 3 (WebKit) |
| Safe area | Headless `env(safe-area-inset-*)` resolved to 0. Extra iPhone-like padding (59 / 0 / 34 / 0) was injected. |
| Home | New test home **77 HB R1 Phone** (`77 HB R1 Phone, 771 R1 Phone Street, Brooklyn, NY 11201`) |
| Accounts | New owner, co-owner, and provider accounts created for this sweep only |
| Measure | Document/`body` `scrollWidth` vs `clientWidth`, plus every visible element whose bounding box crossed the left or right viewport edge |

`.app { overflow: hidden }` and `html, body, #root { overflow-x: hidden }` can keep `scrollWidth === clientWidth` even when a child extends past the edge. Those clipped spills are listed. Day-strip columns that sit past the right edge inside `.week { overflow-x: auto }` are treated as contained horizontal scroll when the last day scrolls fully into view and nothing in that column is clipped.

## Verdict

The earlier signed-in phone spills are gone on this combined build, except Leaflet tile layout boxes.

1. **Password Show/Hide at 375 WebKit:** fixed. The Show control stays inside the frame on sign-in and reset password at every tested width, in Chromium and WebKit. At 375 the toggle right edge is 342.
2. **Inbox timestamp:** fixed. The visible `span.v3-inbox-time` right edge is 346 at 375, inside the viewport, for owner, co-owner, and provider.
3. **Book and provider Schedule day strips:** contained. Later day columns sit past the right edge inside the horizontal week scroller. After scrolling to the end, the last day is fully in view at every width and engine. Nothing in the last column is clipped.
4. **Leaflet tiles:** layout boxes still extend far past the right edge (tile container right edge about 1627–1634). The map frame itself stays inside the viewport (`overflow: hidden`), and the tiles are clipped by the map. The same layout-box spill is present behind the Running low sheet.
5. **Co-owner Remove and Leave home:** both fit. At 375, Remove ends at 216.9 (Chromium) / 215.8 (WebKit). Leave home ends at 242.3 (Chromium) / 241.3 (WebKit).

Document-level horizontal scroll (`scrollWidth > clientWidth`) did not appear on any measured screen.

## Overflow table

Cells list widths and engines where a visible element’s bounding box crossed the viewport edge. Empty means no overflow at 375 / 390 / 402 / 430 on either engine.

| Screen | Persona | Result | Offending elements |
|---|---|---|---|
| Sign in, password form | signed-out | none | Show stays inside. Right edge 342 at 375. |
| Reset password | signed-out | none | Password toggle stays inside. |
| People, Co-owners tab | owner | none | **Remove** right edge 216.9 at 375 Chromium |
| People, Co-owners tab | co-owner | none | **Leave home** right edge 242.3 at 375 Chromium |
| Inbox list | owner, co-owner, provider | none | `span.v3-inbox-time` right edge 346 at 375 |
| Book provider | owner, co-owner | contained scroll | `section.day-col` past the right edge inside `.week`; last day scrolls fully into view |
| Provider Schedule | provider | contained scroll | `section.day-col` in the week strip; last day scrolls fully into view |
| Provider Today | provider | 375, 390, 402, 430 Chromium and WebKit | `div.leaflet-tile-container` layout box extends to about x=1634; map clips visually |
| Provider Running low sheet | provider | 375, 390, 402, 430 Chromium and WebKit | Same Leaflet tile boxes behind the sheet |
| Invoice detail | owner, co-owner, provider | none | Real invoice `inv-visit-b5s1nvgqe` |
| Invoice pay | owner, co-owner | none | Pay screen for that invoice |
| Invoice paid | owner, co-owner | none | Paid screen for that invoice |
| Note detail | owner, co-owner, provider | none | `/knowledge/kb-8ea2x79ig` |
| Clock-out | provider | none | Clocked-out invoice screen after checkout |
| Invoice draft / push | provider | none | Draft and push screens for the same invoice |

Welcome, role picker, sign-up, scan, invite, QR, settings, wallet, visit detail, chat thread, house tabs, and the other measured routes did not overflow.

## Earlier spills, rechecked

| Earlier spill | This sweep |
|---|---|
| Password Show/Hide at 375 WebKit | Gone. Toggle right edge 342 at 375 WebKit and Chromium. |
| Inbox timestamp at 375 Chromium | Gone. Visible time right edge 346 at 375. |
| Book day columns past the right edge | Still past the edge inside the week scroller. Last day scrolls fully into view. |
| Provider Schedule day columns | Same contained scroll. Last day scrolls fully into view. |
| Leaflet tiles clipped by the map | Layout boxes still extend to about x=1634. Map frame stays in view and clips the tiles. |
| Co-owner Remove / Leave home | Both fit at every tested width and engine. |

## Screenshots

Remaining Leaflet layout-box spill, clipped by the map:

- `screenshots/chromium/375/provider-today.png`
- `screenshots/webkit/375/provider-today.png`
- `screenshots/chromium/375/provider-running-low.png`
- `screenshots/webkit/430/provider-today.png`

Earlier spills that now fit:

- `screenshots/webkit/375/signed-out-signin-password-fit.png`
- `screenshots/chromium/375/owner-inbox-fit.png`
- `screenshots/chromium/375/owner-book-fit.png`
- `screenshots/webkit/375/provider-schedule-fit.png`
- `screenshots/chromium/375/owner-people-coowners-fit.png`
- `screenshots/webkit/375/coowner-people-coowners-fit.png`

## Coverage

Measured for owner and co-owner: Today, House tabs, print, People, invite sheet, Inbox, thread, propose time, Wallet, Schedule, Settings, notifications, profile, household, home profile, photo, invite hub, invite QR, scan, visibility, vendor pass, emergency, new note, one-time note, dictate, note detail, proposals, search, add/edit/remove provider, join requests, backup, feedback, notify settings, referrals, annotate, walkthrough, voice message, confirm/reschedule/cancel visit, clock-out, invoice draft, receipt scan, payout gate, invoice push, cancel fee, add home, packet, visit detail, Book, invoice detail, invoice pay, and invoice paid.

Measured for provider: Today, Schedule, Homes, client, Wallet, profile, Inbox, thread, visit, settings, notifications, scan, emergency, receipt scan, clock-out, invoice draft, payout gate, invoice push, invoice detail, note detail, House, and Running low.

Signed-out: welcome, role picker, owner and provider sign-up, sign-in, password sign-in, scan, invite, helper invite, co-owner invite, reset/set password, recover, missing pass, missing confirm link, review, not found, feedback, add home.

1,288 route measurements, 0 navigation errors. Raw measurements: `results/chromium-all.json`, `results/webkit-all.json`, `results/all.json`, `results/recheck.json`.

Invoice, pay, paid, note detail, clock-out, and invoice draft/push were measured against records created on this home: note `kb-8ea2x79ig`, visit `visit-b5s1nvgqe`, invoice `inv-visit-b5s1nvgqe`.

## Not tested

- A physical iPhone, native iOS/Android shells, or Safari on device
- Landscape, keyboard-open, or Dynamic Type / larger text
- Live camera QR scan, real push, Venmo/Zelle handoff
- Signed-in `/review` as an admin
- Other agents’ homes, including `77 HB Phone Test`, `77 HB Fix Phone`, `77 HB Test Lane`, and `77 HB Joint Test`, and the owner’s real accounts

## Test data

Home: `77 HB R1 Phone, 771 R1 Phone Street, Brooklyn, NY 11201`. Provider `HB R1 Phone Cleaner`, co-owner `HB R1 Phone Co-owner`. Credentials are not stored in this branch.
