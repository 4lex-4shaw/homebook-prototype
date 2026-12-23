# Homebook fixes so far, for review

This draft pull request is for Alex to review the combined Homebook fixes against `main` at `f082630`. It starts from `fix/pr207-r2-partial` at `5851d18`. That source includes draft PR 207, the round 1 fix branches, round 2 backend, and round 2 people. It does not include unfinished round 2 visits work, which was not pushed.

No application code was removed from this review branch. Each known-bugged item is listed below. Where an earlier attempted change is still in the tree, it could not be separated from working fixes without guessing. No new fixes were written. Visit value display was left unchanged.

This pull request is for review only. It should not be merged until Alex decides.

## Included fixes

### Sign-in, sign-up, and profiles
- Sample sign-up and sign-in bypass is removed. Sign-up fields start empty.
- After the email link is sent, the screen tells people to open the link. Verify and Continue is gone.
- Provider confirmation keeps the provider role and lands on provider onboarding.
- Password reset, recovery, and sign out are present.
- Password sign-in heading says Sign in.
- Provider Venmo and Zelle stay filled after same-browser reload. A fresh browser still depends on unapplied payout migrations.
- Provider profile can be edited. Owner rate edits show on owner and co-owner screens.

### People, invites, notes, and access
- Helper invite status stays Active after accept. Show QR Code after join does not reopen a pending invite.
- Pending helper invites list each contact once.
- New-note photo attach keeps the draft title and body.
- Provider note search updates live.
- Saved notes appear once on the provider packet.
- Saved pets no longer use sample copy.
- 1-time vendor pass opens the real pass manager.
- Request access is offered when a second account claims an owned address.
- Access removal reached the removed co-owner in the round 1 joint run.
- Dead confirmation links hide Confirm.

### Visits, booking, and live visit
- Booking requests store a proposal. The provider can accept, and the visit can land on the calendar.
- Confirmation links are readable on owner bubbles.
- Deleted or cancelled visits reject confirmation after the live check.
- Cancelled and checked-out visit titles no longer say Live.
- Check-in, checklist, proof photo, restock to owner Today, and check-out passed round 1 verification.
- Clock-out can enable after check-in. Proof photo opens a file chooser.
- Restock issues stay visible to the owner.

### Chat, voice UI, and alerts
- Chat messages sync live in both directions.
- Offline send uses a plain connection message and delivers after reconnect.
- Voice Message records in the current thread and no longer uses the Maria script.
- In-app alerts list visit and message updates.

### Invoices and wallet
- Sample wallet amounts are gone. Clock-out builds a real draft invoice from the visit.
- The draft invoice can reach the owner wallet. Invoice Send is still listed under known-bugged items.

### Phone frame
- Welcome, sign-in, sign-up, password Show and Hide, inbox timestamps, week strips, and co-owner Remove and Leave home fit the tested phone widths.

### Backend migrations in this branch
- `20261223160000` E2E sync, confirmation, invoice, and proposal helpers.
- `20261223180000` confirmation liveness, revoke grants, and proposal turn limits.
- `20261223181000` helper invite accept and reuse.
- `20261223182000` provider rate on accepted visits.
- `20261223183000` provider own payout pull.
- `20261223184000` helper invite accept once.
- `20261223185000` provider visit ownership.

## Known-bugged items left out

These items are still failing or unverified. Round 2 visits work for the first four was not finished or pushed. The later items were not fixed in pushed code. Work on them continues separately from this review pull request.

- Invoice send: the provider taps Send and the owner wallet stays Held in draft.
- B7: the voice memo is not delivered, and playback can show This clip isn't stored in this browser.
- B18: the one-time note picker can show undefined and can miss visits.
- A checked-out visit page still shows a Live visit section label.
- B3: provider cancel left the visit Scheduled on the round 1 single check. The joint check passed. Pushed code is not treated as a finished fix.
- Owner cancel said That visit isn't on the calendar on the round 1 single check.
- Owner Request reschedule showed no card on the provider thread.
- Agenda listed the same cleaner visit twice. The emergency sheet listed a contact twice. Round 2 noted one co-owner duplicate still seen.
- Event edit had no provider on the edited event.

## Left in because the change could not be separated

No known-bugged change was removed. The attempted earlier edits sit in the same files as fixes that passed verification.

- Invoice send shares `src/pages/v3.tsx`, `src/lib/providerRemote.ts`, and invoice sync with draft invoice save, which did reach the owner wallet.
- B7 voice delivery shares `src/pages/day1.tsx`, `src/components/VoiceNotes.tsx`, `src/lib/providerRemote.ts`, `src/lib/homeSync.tsx`, and `src/lib/photoUpload.ts` with the unscripted voice screen and later playback retry.
- B18 picker and pin logic share `src/pages/knowledge.tsx` with note draft restore, which passed.
- The Live visit section label is original panel markup in `src/components/LiveVisitPanel.tsx`. The verified title fix is in `src/pages/visits.tsx`. The panel also holds proof photo, restock, and clock-out changes that passed.
- B3 and owner cancel share `cancelVisit` in `src/lib/store.tsx` with confirmation revoke used by B1.
- Request reschedule shares message pending and proposal sync with booking requests, which passed.
- Agenda and emergency duplicates have no separate failed patch. Visit materialize and household merge also support booking and co-owner sync.
- Event edit uses `saveAppointment` in `src/lib/store.tsx`, which also writes confirmation revoke on time changes.

## Migrations

All migration files in this branch are kept, including `20261223180000` through `20261223185000`.

None of `20261223180000` through `20261223185000` are applied to live Supabase. Applying them needs Alex's yes. This review work did not apply or roll back anything on live Supabase.

Live `confirmation_preview` still returns `no` when the remote booking test creates a confirmation without a visit row. That matches the unapplied `20261223180000` follow-up.

## Test and build

- `npm test`: 432 passed, 1 failed. The failure is the expected live case `src/lib/household.remote.test.ts` "books a visit only after the provider token is answered YES". Expected `pending`, received `no`. No other test failed.
- `npm run build`: succeeded.
