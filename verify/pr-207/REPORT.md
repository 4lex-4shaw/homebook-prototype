# PR #207 single-item verification

Branch under test: `cursor/fix-v3-e2e-bugs-cae8` at `aace778`.
Verification branch: `verify/pr-207`.
Scope of this agent: single-item checks only. Joint E2E, phone overflow, and main-vs-migrated-backend regression were left to other agents.

Backend: live Supabase project `ffhmsxgqzmljpyyidfrz`. No new migrations were applied. Local Docker/Supabase was not available. Test home: `77 HB Test Lane`. Test accounts: `alex.forshaw+hb207*@gmail.com`.

Build checks on the PR commit:
- `npm test`: 413 passed, 1 failed. `src/lib/household.remote.test.ts` expected `confirmationPreview` status `pending` and received `no`, because the migrated preview now rejects a token whose visit is not live.
- `npm run build`: succeeded.

Raw evidence is in `verify/pr-207/results.json`. Screenshots are named below.

## Bugs B1 to B20

| Item | Single result | Evidence |
|---|---|---|
| B1 Deleted/replaced visits still confirmable | PASS | After edit, old token `9kkydNoZIUDn7Zt6LmO4qw` showed "This confirmation link isn't valid." After delete, the new token was also invalid and Confirm was gone. Shots: `b1-old-token-after-edit-390`, `b1-new-token-after-delete-390`. |
| B2 Provider cannot answer booking/reschedule | PARTIAL | Dana's thread showed Accept, Decline, and Propose other times for "HB207 B2 retest different time". Accept toasted "Time accepted" and "That visit isn't on the calendar". Dana's week stayed Open. Shots: `b2-dana-request-retest-390`, `b2-dana-after-accept-retest-390`. |
| B3 Provider cancel does nothing | PASS | Dana cancelled the Dec 28 9:00 visit. Toast "Visit cancelled". After reload the visit stayed cancelled. Shot: `b3-after-cancel-390`. |
| B4 Sample sign-up/sign-in bypass | PASS | Sign-up fields were empty. Sample code `482916` did not enter a home. Shot: `b4-signup-empty-390`. |
| B5 Fake QR / scanner | PASS | Decoded QR was `https://4lex-4shaw.github.io/homebook-prototype/#/invite/869a57e5bc119775a78e46c0a1f536413466`. Scan page asked for a typed code and did not invent Chelsea. Camera scan was not exercised. |
| B6 Invented wallet/invoice/profile | PARTIAL | Invented `$123.75`, Chelsea, and `$387` were gone. Pat checked in, checklist reached 3/3, session estimate stayed `$0`. Clock Out stayed disabled. Owner wallet stayed `INVOICES TO PAY (0)`. Shots: `b6-clockout-final2-390`, `b6-wallet-final2-390`. |
| B7 Scripted chat voice message | COULD NOT TEST | Two later attempts missed the transcript field or opened Voice Message with no thread. An earlier attempt showed Dana's voice screen, empty transcript, and no Maria script, but the message was never delivered. Shots: `b7-recording-retry-390`, `b7-voice-open-390`. |
| B8 Sample photo/video note screens | FAIL | Photo opened a real file picker and a real test image. After Attach, title and body were empty and no photo was attached. Shots: `b8-draft-filled-390`, `b8-annotate-real-photo-390`, `b8-after-attach-retest-390`. |
| B9 Password reset, recovery, sign out | PASS | Password sign-in has Forgot password. `/backup` shows Sign out, transfer, and delete. |
| B10 1-time vendor pass | PASS | Access has "Create a 1-time vendor pass". A pass was saved with a real `/#/pass/` link. |
| B11 Request access to claimed address | PASS | Second account saw "Request access to this home". Owner join-requests listed the pending request. |
| B12 Alerts never arrive | PASS | Owner Alerts showed "HB207 owner alert ping". Pat Alerts showed "HB207 provider alert ping". Push delivery was not tested. Shots: `b12-owner-retry-390`, `b12-pat-notifications-390`. |
| B13 Proposal stays pending / wrong trade | PASS | Search found one "Kitchen espresso tip HB207". Pat could see it. Dana could not. Pending badge was gone. Shot: `b13-owner-search-390`. |
| B14 Sample names on real homes | PASS | Owner and provider screens did not show Chelsea, Sarah, Maria, or Miso. Access no longer shows Apt 4B. |
| B15 Saved instruction wrong destination | PASS | Saved kitchen instruction was not labelled Pets / Dog Walkers. |
| B16 Feedback prefilled sample text | PASS | Form opened empty. No HB-2048 sample text. |
| B17 Helper still Invited | FAIL | Pat showed On Site. Dana still showed Invited. Pending helper invites still listed Pat twice and Dana once. Shot: `b17-people-retest-390`. |
| B18 1-time note pinning | PASS | Form required a real upcoming visit. Pat 1-Time (1) showed "HB207 one-time for Pat only". Dana 1-Time (0). Shots: `b18-pat-onetime-final-390`, `b18-dana-onetime-final-390`. |
| B19 Confirm links invisible on owner bubbles | PASS | Owner bubble showed the full `/#/yes/` URL in light underlined text. |
| B20 Layout and offline copy | PASS | Co-owner name and Remove were readable. Running low sheet was usable. Offline send did not show raw `TypeError: Failed to fetch`. |

## Sync gaps

| Item | Single result | Evidence |
|---|---|---|
| Chat live | PASS | Message appeared on the other open thread in 1843 ms. |
| Booking live | PASS | Dana's open week changed from Open to `24 Thu 9:00 AM · Waiting` in 1226 ms. |
| Event edit live | COULD NOT TEST | Dana's week view only showed Wed-Fri. The Dec 26 event never appeared. |
| Event delete live | COULD NOT TEST | Same Dec 26 event never appeared on Dana's open week view. |
| Owner cancel live | COULD NOT TEST | Month-view visit pill was not visible, so Cancel visit could not be opened. |
| Provider cancel live | COULD NOT TEST | Owner live schedule stayed on Dec 27 and only showed Dana's still-waiting visit. B3 already showed provider cancel works after reload. |
| Check-in live | PASS | Owner Today showed "Pat is here" while that screen stayed open. |
| Check-out live | COULD NOT TEST | Checkout never completed. |
| Feedback live | COULD NOT TEST | Month-view visit pill was not visible, so the feedback form could not be opened. |
| Notes after reload | PASS | Owner, Pat, and co-owner search all found "HB207 live note". |
| Notes live | FAIL | Pat search stayed open and still said Nothing matches "HB207 live note 2" after the owner saved that note. Shot: `sync-note-live-pat-390`. |
| Restock | PASS | Owner Today showed "Kitchen supply is low". |
| Emergency contacts | PASS | Owner saved "HB207 Super". Co-owner sheet showed the same contact. |
| Home nickname on provider header | PASS | Pat header changed to "HB Test Nickname" in 1195 ms. |
| Provider rate | FAIL | Owner profile showed `$42 / hr`. Dana profile still showed `$0/hr`. |
| Provider profile edits | FAIL | Save said "Profile saved" and owner People later showed `Venmo @hb207pat`, but Pat profile after reload had an empty Venmo field. Phone `9175550101` did persist. Shot: `sync-profile-pat-retest-390`. |
| Invoices and payments | COULD NOT TEST | Checkout and invoice send did not complete. Owner wallet stayed `$0.00` and `INVOICES TO PAY (0)`. |
| Alerts | PASS | Same as B12. |
| Access removal | COULD NOT TEST | Removing Pat, Dana, or the co-owner would break the shared test home used by the parallel agents. |

## Could not test

- B7 voice delivery, after two missed transcript/thread attempts.
- Live event edit/delete, owner cancel, provider cancel, check-out, feedback, invoices, and access removal, for the reasons above.
- Real camera QR scan, SMS, push delivery, Venmo/Zelle handoff, and emailed magic links.
- Joint E2E, phone overflow, and main frontend against the migrated backend: out of scope for this agent.
