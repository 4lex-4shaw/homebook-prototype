# PR #207 round 1 single-item verification

Branch under test: `fix/pr207-r1-combined` at `9ff8034`.
Verification branch: `verify/pr207-r1-single`.
Application code was not changed. No pull request was opened. The live Supabase project `ffhmsxgqzmljpyyidfrz` was not migrated.

Backend tested: live project `ffhmsxgqzmljpyyidfrz`. Local Docker/Supabase was not available, so migrations `20261223180000`, `20261223181000`, `20261223182000`, and `20261223183000` were not applied anywhere for this run. Each failure below notes whether it depends on one of those unapplied migrations.

Served from `npm run build` + `npm run preview` at `http://127.0.0.1:4173/homebook-prototype/`. Browser: Playwright Chromium, 390×844.

## Build

- `npm test`: **429 passed, 1 failed** (430 total).
  - Failed: `src/lib/household.remote.test.ts` › `books a visit only after the provider token is answered YES`
  - Expected `preview.status` `pending`, received `no`
  - This remote test talks to the live project. It does not depend on the four unapplied follow-up migrations.
- `npm run build`: succeeded.

## Test home and accounts

New home only: **77 HB R1 Single**, later nicknamed **77 HB R1 Nick**, address `77 HB R1 Single, Apt 1, Brooklyn, NY 11201`.

Existing homes such as **77 HB Test Lane** were not edited.

Reused confirmed accounts, after password reset:

| Role | Account |
|---|---|
| Owner | `alex.forshaw+hb207owner@gmail.com` |
| Cleaner | `alex.forshaw+hb207pat@gmail.com` |
| Walker | `alex.forshaw+hb207dana@gmail.com` |
| Co-owner | `alex.forshaw+hb207co@gmail.com` |
| Outsider / second helper | `alex.forshaw+hb207second@gmail.com` |

`/#/add-home` created the home on the owner recovery key, but `my_homes` did not list it and invite RPCs returned `not a member`. The home was then claimed with the same `claim_home` call the first-home onboarding form uses. After that, invites worked.

Confirmation and reset mail landed in Gmail Spam. Later sends hit `Too many confirmation emails were sent recently` and `email rate limit exceeded`. Invite links copied from the UI still worked.

## Visit value display, as observed

These are recorded only. They are not scored as bugs.

| Screen | Observed |
|---|---|
| Owner People | Pat `Cleaner · $42/hr`. Dana `Dog walker · $38/walk`. |
| Book slot sheet | `Cleaner with Pat Cleaner R1 · $42` |
| Live visit timer | Session est. `$126` for the 9:00 AM–12:00 PM slot |
| Clock-out | `0.25h × $42.00/hr`, session labor `$10.50` |
| Owner wallet | `INVOICES TO PAY (1)`, `Pat Cleaner R1 · 1 Visits`, `Held in draft`, `Pay $10.50` |
| Visit payment row | Pat `Payment · $42`. Dana `Payment · $0` after Accept. |
| Pat profile before any visit | `Cleaner · $0/hr` |
| Pat profile after the visit | `Cleaner · $42/hr` |

## Password sign-in heading

The password sign-in screen heading says **Create your account**. Subcopy is `Step 2 of 3 · Synced across devices`. Shot: `auth-signin-password`.

## Results

| Item | Result | Migration dependence | Evidence |
|---|---|---|---|
| B1 Deleted/replaced visits still confirmable | PASS | Live backend already rejected the cancelled token on reopen. `20261223180000` was not applied. | After owner cancel, the Friday token first showed `This visit was changed or removed` with Confirm still on screen (`b1-token-after-cancel`). Reopening the same token showed `This confirmation link isn't valid.` and no Confirm (`b1-dead-token-reopen`). |
| B2 Provider cannot answer booking/reschedule | PASS | Accept wrote the visit on the live backend. | Dana Accept toasted `Time accepted`. Visit `Wed, Dec 30 · 11:00 AM–12:00 PM` opened. The old toast `That visit isn't on the calendar` did not appear on Accept. Shots: `b2-dana-thread`, `b2-dana-after-accept`. |
| B3 Provider cancel does nothing | FAIL | Cancel UI ran against the live backend. Not tied to the four unapplied migrations from this run. | Dana opened Cancel visit, confirmed `Cancel this visit?`, and the visit stayed `Scheduled` after reload. Shot: `b3-cancel-modal`, `b3-dana-cancel`. |
| B4 Sample sign-up/sign-in bypass | PASS | Frontend. | Sign-up fields were empty. Sample digits `482916` did not enter a home. Shot: `b4-sample-code`. |
| B5 Fake QR / scanner | PASS | Frontend. | Scan page asked for a typed invite code. Camera was blocked in this browser. Shot: `b5-scan`. |
| B6 Clock Out disabled, $0 invoice | PASS | Clock-out and `$10.50` invoice used the live backend. | After check-in and checklist 3/3, Clock Out was enabled. Clock-out showed `0.25h × $42.00/hr` and `$10.50`. Shots: `pat-checklist`, `clock-out`. |
| B7 Voice message | FAIL | Send used the live backend. | Voice screen was `Voice Message · Pat Cleaner R1`, empty transcript, no Maria script. A WAV attached and Send returned to the thread. Owner later showed `Voice memo` and `This clip isn't stored in this browser.` Pat's thread never showed the memo. Shots: `b7-voice-open`, `b7-voice-owner`, `b7-voice-pat`. |
| B8 Note photo attach emptied draft | PASS | Frontend plus live save. | Photo opened a file chooser. After Attach, title and body stayed filled and the red photo saved with the note. Tapping Photo first asked `This note is not saved. Leave without saving?`. Shots: `b8-photo-picked`, `b8-note-saved`. |
| B9 Password reset, recovery, sign out | PASS | Live auth. | Forgot password sent a reset mail. Reset page updated the password. Sign-in with the new password worked. Backup shows Sign out. |
| B10 1-time vendor pass | PASS | Frontend hub. | Access/invite hub showed `1-Time Pass` and `Create` copy for a vendor web pass. A pass was not saved in this run. Shot: `b10-pass-hub`. |
| B11 Request access to claimed address | PASS | Live address claim. | Second account saw `Someone already manages this address` and `Request access to this home`. Owner join-requests listed the pending request. Shots: `b11-request-access`, `b11-owner-requests`. |
| B12 Alerts never arrive | PASS | Live in-app alerts. Push was not tested. | Owner Alerts listed check-in, check-out, cancel, and visit updated. Pat Alerts listed check-in, check-out, and the confirmation message. Shots: `b12-owner-alerts`, `b12-pat-alerts`. |
| B13 Proposal stays pending / wrong trade | COULD NOT TEST | — | Provider note proposal and approval were not completed in this run. |
| B14 Sample names / pet sample copy | PASS | Frontend. | Real home screens used Pat Cleaner R1, Dana Walker R1, and 77 HB R1 Single. Saved pet `R1Pet` showed `Tabby, indoor` and `0 Notes`. No Shiba Inu sample copy. Shot: `b14-pet-saved`. |
| B15 Saved instruction wrong destination | PASS | Frontend. | Saved kitchen note appeared on the provider packet as `GENERAL` / `All providers`, not Pets / Dog Walkers. |
| B16 Feedback prefilled sample text | PASS | Frontend. | App feedback form opened empty. Shot: `b16-feedback`. |
| B17 Helper still Invited | PASS | Live invite accept. `20261223181000` was not applied. | After Pat and Dana accepted, People showed both `Active`. Pending helper invites were gone. Shot: `b17-people-after-accept`. |
| B18 1-time note pinning | PARTIAL | Frontend. | Form required an upcoming visit. While a Dec 26 event existed, the picker read `undefined · Sat, Dec 26 · 9:00 AM`. After that event was deleted, the picker said `No upcoming visit` and pin toasted `Pick an upcoming visit first.` Dana's Dec 30 visit was not offered. Shots: `b18-onetime`, `b18-pinned`. |
| B19 Confirm links invisible on owner bubbles | PASS | Frontend. | Owner green bubble showed the full `/#/yes/` URL in light underlined text. Shot: `b19-owner-confirm-bubble`. |
| B20 Layout and offline copy | PASS | Frontend. | Offline send said `No connection. The message stayed on this device and will send when you are back online.` No raw `TypeError: Failed to fetch`. Shot: `b20-offline`. |
| Show QR after helper accepted | PASS | Live backend. `20261223181000` was not applied. | Show QR for Pat said `Pat Cleaner R1 already joined this home.` People stayed `Active`. Shots: `qr-after-accept-pat`, `people-after-qr`. |
| Leftover invite text `3 other active client homes` | PASS | Frontend. | Unsigned Dana invite and signed-in helper packets did not show `3 other active client homes`. Signed-in helpers skipped the pre-accept card and opened the packet. Shots: `invite-copy-unsigned`, `invite-copy-second`. |
| Provider rate on the provider's own profile, before any visit and after reload | FAIL | Before any visit, Pat saw `$0/hr`. After the visit, Pat saw `$42/hr` after reload. The before-visit miss matches the unapplied `20261223182000` / `20261223183000` provider_pull change. | Shots: `pat-own-profile-before-visit`, `pat-profile-after-visit`. |
| Invoice amount = hours worked × hourly rate, and reaches the owner | PASS | Live invoice save. | Clock-out `0.25h × $42.00/hr` = `$10.50`. Owner wallet showed `Pay $10.50`, `Held in draft`. Shots: `clock-out`, `owner-wallet-after-checkout`. |
| Restock reaches the owner's open Today | PASS | Live phase4/home pull. | Owner Today, without reload, showed `R1 Single sponges low` under Restock & Fix Queue. Shot: `restock-owner-today-scrolled`. |
| Proof photo Add photo opens a file chooser and attaches | PASS | Live visit proof. | Add photo opened a file chooser. Owner checked-out visit showed the red visit photo. Shot: `owner-visit-after-checkout`. |
| Cancelled and checked-out visits must not show a LIVE header | PASS | Frontend. | Cancelled header: `Pat Cleaner R1 · Cancelled`. Checked-out header: `Pat Cleaner R1 · Checked out`. Neither said LIVE. Shots: `live-header-cancelled`, `owner-visit-after-checkout`. |
| Saved notes appear once on the provider packet | PASS | Live note pull. | Dana and Pat packets listed `R1 Single kitchen note` and `R1 live note 2` once each. |
| Sign-in/sign-up after the link is sent: Verify & Continue | COULD NOT TEST | Live mail. | A later Send link hit `Too many confirmation emails were sent recently`, so the post-send button could not be exercised. Current source after a successful send labels the button `Resend sign-in link`. Shot: `verify-continue-after-send`. |
| New provider following the email link lands on provider onboarding, not Add your home | COULD NOT TEST | Live mail. | A new provider signup was not completed because confirmation mail was rate-limited. Reused helpers already had accounts. |
| Provider Venmo/Zelle persist after reload, same browser and fresh browser | PARTIAL | Same-browser reload kept `hbr1pat` and `pat-r1@example.com`. Fresh browser showed empty Venmo and Zelle. That fresh-browser miss matches unapplied `20261223183000`. | Shots: `pat-payout-reload`, `pat-payout-fresh-browser`. |
| Password reset end to end | PASS | Live auth. | Owner, Pat, Dana, co-owner, and second account each reset from Forgot password and signed in with the new password. |
| Password sign-in heading | Observed | Frontend. | Heading is `Create your account`. |

## Sync

Live means an already open screen changed without reload.

| Object | Live | After reload | Evidence |
|---|---|---|---|
| Chat owner → provider | PASS | PASS | Pat's open thread showed `R1 owner chat ping`. Shot: `sync-chat-pat-live`. |
| Chat provider → owner | PASS | PASS | Owner's open thread showed `R1 pat chat ping`. Shot: `sync-chat-owner-live`. |
| Booking / new visit | PASS | PASS | Pat week changed to `24 Thu 9:00 AM · Waiting` while that screen stayed open. Shot: `sync-booking-pat-live`. |
| Event edit | PARTIAL | Owner PASS | Owner agenda changed to `R1 Single event edited`. The event had no provider, and Pat's week stayed Open. Shot: `event-edited`. |
| Event delete | PASS on owner | Owner PASS | Owner agenda dropped the Dec 26 event. Provider live delete was not separately proven. Shot: `event-deleted`. |
| Cancel by owner | FAIL | FAIL | Owner visit page for Dana's Dec 30 visit said `That visit isn't on the calendar`. Dana stayed Scheduled. Shots: `owner-cancel-dana`, `sync-owner-cancel-dana-live`. |
| Cancel by provider | FAIL | FAIL | Same Dana visit stayed Scheduled after provider cancel. See B3. |
| Check-in | PASS | PASS | Owner Today showed `Pat is here` while that screen stayed open. Shot: `sync-checkin-owner-live`. |
| Check-out | PASS | PASS | Owner visit showed `Checked out`. |
| Feedback | PASS | PASS | Owner saved 5 stars and `R1 feedback note`. Pat's visit later showed the same comment. Shot: `feedback-saved`. |
| Notes | PASS | PASS | Pat house count went from Cleaner (1) to Cleaner (2) live. Packets listed both notes after reload. Shot: `sync-note-pat-reload`. |
| Emergency contacts | PASS | PASS | Owner saved `R1 Super`. Co-owner emergency sheet showed the same contact. Shot: `sync-emergency-co`. |
| Home nickname | PASS | PASS | Pat header changed to `77 HB R1 Nick` live. Shot: `sync-nickname-pat`. |
| Provider profile / rate | FAIL before visit; PASS after visit | Same | See rate row above. |
| Provider Venmo/Zelle | Same browser PASS | Fresh browser FAIL | See payout row above. |
| Invoices | PASS | PASS | Owner wallet showed `$10.50` draft after checkout. |
| Alerts | PASS | PASS | See B12. |
| Access removal | FAIL | FAIL | Co-owner Remove was clicked. No confirm step appeared. Co-owner list still showed R1 Co, and the co-owner still opened 77 HB R1 Nick. Shots: `coowner-remove-modal`, `access-co-live`. |

## Still failing

- B3 provider cancel leaves Dana's visit Scheduled.
- Owner cancel of that same visit says `That visit isn't on the calendar`.
- B7 voice memo does not reach Pat; owner later cannot play the clip.
- Provider profile rate stays `$0/hr` before any visit. Depends on unapplied `20261223182000` / `20261223183000`.
- Venmo/Zelle survive same-browser reload and disappear in a fresh browser. Depends on unapplied `20261223183000`.
- Co-owner Remove did not remove access.
- `npm test` is 429/430 because the live confirmation preview returns `no` for the remote booking test.
- Password sign-in heading still says `Create your account`.

## Could not test

- B13 provider note proposal.
- Verify & Continue after a successful link send, because mail was rate-limited.
- New provider email-link onboarding, for the same mail limit.
- Real camera QR scan, real microphone capture, SMS, and push delivery.
- Local Supabase with the four new migrations applied: Docker was not available.
