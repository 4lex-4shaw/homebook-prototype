# Joint verification of fix/pr207-r1-combined

Joint run of `fix/pr207-r1-combined` at `9ff80346f19ea72ff563d5972ffc7a46ee598183`. Five round-1 fix branches are present together. This is verification only. Application code was not changed. The live Supabase project `ffhmsxgqzmljpyyidfrz` was not migrated, reverted, or altered.

## Build

- Branch under test: `fix/pr207-r1-combined` (`9ff8034`)
- Report branch: `verify/pr207-r1-joint`
- Served locally from `npm run build` + `npm run preview` at `http://127.0.0.1:4173/homebook-prototype/`
- `npm test`: **429 passed, 1 failed**
  - Failed: `src/lib/household.remote.test.ts` › `books a visit only after the provider token is answered YES`
  - Expected `preview.status` `pending`, received `no`
  - Live `confirmation_preview` still returns `no` when no matching visit row exists. The remote test creates a confirmation without a visit record.
  - **Depends on unapplied migration `20261223180000`**, which keeps a token pending while the visit row is still waiting to be saved.
- `npm run build`: succeeded

Live migration history currently ends at `20261223155346` (`e2e_sync_confirm_invoice_proposal`). These branch migrations are **not** applied live:

| Version | File | What it changes |
|---|---|---|
| `20261223180000` | `confirm_live_revoke_proposal_limits.sql` | Confirmation liveness, revoke, proposal turn limits |
| `20261223181000` | `helper_invite_accept_reuse.sql` | One open helper invite; refuse invite after join |
| `20261223182000` | `provider_rate_accepted_visit.sql` | Provider pull keeps own rate; Accept can create the visit |
| `20261223183000` | `provider_own_payout_pull.sql` | Provider pull keeps own Venmo, Zelle, rate, bio |

## Test home and accounts

New home only: **77 HB R1 Joint**, later nicknamed **77 HB R1 Nick**, address `77 HB R1 Joint, Brooklyn, NY 11201`.

Other test homes and real accounts were not opened or edited.

| Role | Account |
|---|---|
| Owner | `alex.forshaw+hbr1j-owner-1798052460@gmail.com` |
| Co-owner | `alex.forshaw+hbr1j-coowner-1798052460@gmail.com` |
| Cleaner | `alex.forshaw+hbr1j-cleaner-1798052460@gmail.com` |
| Walker | `alex.forshaw+hbr1j-walker-1798052460@gmail.com` |

Sign-up used the real Create new account screen and the real confirmation email. Confirmation mail landed in Gmail Spam. The emailed link redirects to GitHub Pages; the same local browser session opened the preview build with the returned auth code. Invite links were copied from the UI. No mocked backend.

Owner, co-owner, cleaner, and walker were signed in at the same time for chat, booking, check-in, restock, and access-removal checks.

## Visit value display (observed only)

Recorded as shown. This report does not judge the amount.

- Cleaner clock-out: `0.25h × $0.00/hr`
- Session labor: `$0.00` (the amount wrapped so the last `0` sat on the next line)
- Owner wallet: **INVOICES TO PAY (1)**, **HB R1 Joint Cleaner · 1 Visits**, **Held in draft**, **Pay $0.00**
- Owner visit payment line after checkout: **Payment · $0**
- Walker visit before cancel: **Payment · $32**

## Flows

| Flow | Result |
|---|---|
| Sign-up, owner and provider | PASS |
| Sign-in link step | PASS |
| Password reset | PASS |
| Add home (signed-in) | PASS |
| Second account adds the same address | PASS |
| Email helper invite and accept (cleaner) | PASS |
| In-person QR invite and code entry (walker) | PASS |
| Co-owner invite and accept | PASS |
| Helper status after accept | PASS |
| Show QR Code after accept | PASS |
| Messaging owner and provider | PASS |
| Chat save as instruction | PASS |
| Voice message | PASS with issues |
| Notes: create, photo, search | PASS |
| New note Photo/Video buttons | PASS |
| Provider note proposal and approval | FAIL |
| 1-time note | PASS |
| 1-time vendor pass | PASS |
| Booking / calendar event and provider confirm | PASS |
| Confirmation links visible on owner bubbles | PASS |
| Request a different time | PASS |
| Request reschedule | PASS with issues |
| New, weekly, edited, and deleted schedule event | PASS |
| Delete / cancel confirmation links (B1) | PARTIAL |
| Owner cancels visit | PASS |
| Provider cancels visit | PASS |
| Check-in, checklist, proof photo, check-out | PASS |
| Visit feedback | PASS |
| Restock (Running low) | PASS |
| Invoice, wallet | PASS with issues |
| Notifications | PASS |
| Emergency contacts | PASS with issues |
| Home nickname | PASS |
| Provider edits own profile and payout handles | PASS |
| Owner-set provider rate | FAIL on provider profile |
| Household member (pet) | PASS |
| Access removal | PASS |
| Offline send | PASS |
| Account recovery, sign out, transfer, delete | PASS (controls present; transfer and delete not executed) |
| Desktop owner pages | PASS |

### Flow notes

**Sign-up / sign-in.** Fields start empty. After Send link, the screen says to open the email link. **Verify & Continue** is gone. **Have a 6-digit code instead?** is the alternate. Provider sign-up landed on **Your Provider Profile**, then **Waiting for a home invite**. Owner landed on **Add your home**. Confirmation mail was not rate-limited during the four sign-ups. A later Forgot password attempt first returned `Too many confirmation emails were sent recently`; a retry sent the reset mail.

**Password reset.** Forgot password sent mail to Spam. The local preview opened **Choose a new password**. Update succeeded. Password sign-in then opened **77 HB R1 Nick**.

**Invites.** Cleaner email invite sent and the UI showed the local invite URL. After accept, People showed **Active** and the pending helper invite left the list. Walker QR showed a typed code. Scan page accepted the code. After both helpers joined, People showed Active / Active. **Show QR Code** for the already-joined walker said **HB R1 Joint Walker already joined this home** and did not create a new pending invite. People stayed Active. Co-owner invite email sent. The share URL pointed at `https://4lex-4shaw.github.io/homebook-prototype/#/invite/...`. After accept, the co-owner opened the home. After reload, People listed the co-owner and no pending invite.

**Second account, same address.** Co-owner saw **Someone already manages this address** and **Request access to this home**.

**B2.** Walker thread showed **Booking request · waiting on a reply** and **Accept Thu, Dec 24 · 9:00 AM–10:00 AM**. Accept toasted **Time accepted**. Walker week changed to **24 Thu 9:00 AM · Scheduled**. Owner visit opened as Scheduled.

**Request reschedule.** Owner visit then showed **Reschedule in progress**. The walker thread did not show a new reschedule card in this run.

**B1.** After owner cancel, the confirmation page still offered **Confirm** and said the visit was changed or removed. Tapping Confirm then said **This confirmation link is no longer valid.** After event delete, the confirmation page still offered **Confirm** with no invalid copy. Tapping Confirm then said **This confirmation link isn’t valid.** The deleted visit did not book. Live preview already treats a missing visit as dead (`npm test` failure). `20261223180000` is the follow-up for tokens whose visit row is not saved yet; this leftover Confirm button is a frontend/live-preview mismatch on this unmigrated project.

**LIVE header.** During the live visit the title was **77 HB R1 Nick · Live**. After checkout the owner title was **HB R1 Joint Cleaner · Checked out**. After provider cancel: **Cancelled**. After owner cancel: **Cancelled**. The checked-out page still has a **Live visit** section label with a **Checked out** chip.

**Check-in / proof / restock / checkout.** Cleaner checked in. Owner Today showed **HB is here / Here now**. Checklist reached 3/3. **Add photo** opened a file chooser and toasted **Photo saved**. Owner visit later showed **Visit photos**. **Running low** reached owner Today as **Kitchen supply is low**. Clock-out completed after the leave checklist was checked.

**Invoice.** Draft invoice synced to the owner wallet at **Pay $0.00**. **Send this invoice ($0.00)** left the owner wallet on **Held in draft**.

**Proposal.** Cleaner sent **R1 espresso tip** and still saw **Pending review**. Owner **Approve Homebook Addition** stayed **Nothing waiting**, including after reload. Search found no espresso note. This run did not prove a dependency on `20261223180000`; the proposal never appeared for the owner on the live backend.

**Notes / B8.** Photo opened annotate, a real file chooser ran, and after Attach the title **R1 kitchen note** and body stayed filled. Save and search found the note. Cleaner packet listed one kitchen instruction card and one **R1 kitchen note**. The instruction title and body are the same sentence, so the packet text repeats that sentence once per card.

**Pet.** **R1Pet** saved as **Beagle mix, joint test** with **0 Notes**. Sample Shiba / harness copy was gone. Co-owner household showed the same pet.

**Rate.** Owner and co-owner showed **$41 / hr**. Cleaner profile stayed **$0/hr**. **Depends on unapplied `20261223182000` / `20261223183000`**, which put the provider’s own rate on `provider_pull`.

**Venmo.** Cleaner saved Venmo `hb-r1-cleaner` and phone `9175550141`. After reload both fields were still filled. Owner People showed **Venmo @hb-r1-cleaner**. The frontend also keeps payout handles in local storage because live `provider_pull` still omits them. A second-device reload was not tested. Full server reload without that cache **depends on unapplied `20261223183000`**.

**Nickname.** Owner save changed the home to **77 HB R1 Nick**. Cleaner and co-owner headers used that nickname.

**Emergency.** Owner saved **R1 water shutoff**. Co-owner sheet showed the same contact. The sheet listed that contact twice.

**Agenda.** After confirm and later after checkout, Agenda listed **R1 cleaner visit** twice.

**Access removal.** Owner removed the co-owner. The co-owner’s open session showed **You no longer have access to this home.** Owner later removed the walker. Walker saw the same lost-access notice and **Waiting for a home invite**. Cleaner stayed Active.

**Offline.** Cleaner offline send showed **Only on this device** and **No connection. The message stayed on this device and will send when you are back online.** After reconnect the owner thread showed the message.

**Voice.** Voice Message opened, recording started, and a typed transcript **Joint voice memo transcript** arrived on the cleaner thread. A real microphone clip was not kept.

## Re-check of earlier joint failures

| Earlier failure | This joint run | Migration note |
|---|---|---|
| Walker Invited badges after QR reinvite | PASS. QR said already joined. People stayed Active. | Frontend handled this without live `20261223181000`. |
| Provider rate stuck at `$0/hr` | FAIL. Owner/co-owner `$41/hr`. Cleaner profile `$0/hr`. | Depends on unapplied `20261223182000` / `20261223183000`. |
| `$0.00` invoice | Observed **Pay $0.00** after clock-out `0.25h × $0.00/hr`. | Amount follows the provider rate on this unmigrated backend. Not judged. |
| Restock not reaching owner Today | PASS. Owner Today showed **Kitchen supply is low**. | Does not depend on the four new migrations. |
| Proof photo Add photo not opening a file chooser | PASS. File chooser opened and **Photo saved**. | Frontend. |
| Pet row sample copy | PASS. **R1Pet / Beagle mix, joint test / 0 Notes**. | Frontend. |
| Verify & Continue doing nothing | PASS. Control is gone after the link is sent. | Frontend. |
| Provider sign-up landing on Add your home | PASS. Landed on provider profile, then waiting for invite. | Frontend. |
| Duplicated notes on the packet | PASS. One kitchen instruction card and one kitchen note. | Frontend. |
| Cancelled or checked-out visits keeping a LIVE header | PASS for the title. Checked-out and cancelled titles no longer say `· Live`. | Frontend. |
| B2 provider cannot answer booking | PASS. Walker Accept put Thu 24 on the calendar. | Does not depend on the four new migrations. |
| B8 photo attach clearing the note | PASS. Title and body stayed after Attach. | Frontend. |
| Provider Venmo save | PASS on this device after reload. Owner People showed the handle. | Same-device cache can hide live `provider_pull` stripping. Server pull still depends on `20261223183000`. |

## Sync matrix

"Live" means an already open screen changed without reload.

| Object | Owner to SP | SP to owner | Co-owner | Live vs reload and latency |
|---|---|---|---|---|
| Chat message | PASS | PASS | PASS both messages visible | Live. About 1425 ms owner to cleaner and 1201 ms cleaner to owner |
| Offline message | n/a | PASS, delivered after reconnect | not rechecked | Seen on owner after reconnect |
| Voice transcript | PASS | n/a | visible on co-owner thread | After send |
| Booking / new event | PASS | n/a | not rechecked after this event | Cleaner week showed Waiting, then Checked out |
| Event time and title edit | PASS | n/a | not rechecked | Agenda after edit |
| Event delete | PASS; confirm tap then invalid | n/a | not rechecked | After delete; Confirm still offered until tap |
| Different-time request | PASS, Accept card on walker | walker Accept created the visit | not rechecked | After send and after Accept |
| Request reschedule | owner showed Reschedule in progress | walker thread had no new card | not rechecked | After owner request |
| Visit confirm | n/a | PASS | not rechecked | Owner agenda Scheduled |
| Cancel by owner | PASS | n/a | not rechecked | Owner visit Cancelled; confirm tap invalid |
| Cancel by SP | n/a | PASS | not rechecked | Walker visit Cancelled; owner agenda dropped the Thursday visit |
| Check-in and checklist | n/a | PASS | not rechecked | Owner Today showed Here now |
| Check-out | n/a | PASS | not rechecked | Owner visit Checked out; Today left Here now |
| Proof photo | n/a | PASS | not rechecked | Owner visit showed Visit photos |
| Visit feedback | PASS | n/a | not rechecked | After checkout |
| Notes (create) | PASS | n/a | co-owner Today showed 1 note, later 2 notes | Cleaner house Cleaner (2) |
| Notes live search | not rechecked as a held search | not rechecked | not rechecked | Search after save found the note |
| 1-time note | PASS | n/a | not rechecked | Cleaner 1-Time (1); walker 1-Time (0) |
| Proposal | n/a | FAIL, owner proposals empty | not rechecked | After reload |
| Restock | n/a | PASS | not rechecked | Owner Today Kitchen supply is low |
| Emergency contact | PASS | n/a | PASS | Co-owner sheet showed R1 water shutoff |
| Home nickname | PASS | n/a | PASS | After save / later open |
| Provider rate | FAIL, SP profile stayed $0/hr | n/a | PASS, co-owner saw $41/hr | After reload |
| Provider profile (payout handle) | n/a | PASS on this device | n/a | After save and reload |
| Invoice | FAIL to leave draft after Send | PASS draft reached owner wallet at $0.00 | not tested | Owner wallet after checkout |
| Notifications | PASS | PASS | not rechecked | After the joint actions |
| Access removal | PASS co-owner and walker | n/a | PASS | Open screens showed lost access |

## Joint-only interactions

1. **Show QR after accept no longer reopened a pending invite.** The walker stayed Active.
2. **Rate edit still did not reach the provider profile.** Owner and co-owner showed `$41/hr`. Cleaner stayed `$0/hr`, so clock-out and the owner draft used `$0.00`.
3. **Restock during the live visit reached owner Today** while that screen was opened after the flag.
4. **Four sessions stayed signed in together** for chat, confirm, check-in, and restock. Co-owner saw both chat directions.
5. **Proposal stayed pending on the cleaner** and never appeared on the owner approval screen.
6. **Agenda duplicated the same visit row** after confirm and after checkout.
7. **Password reset mail was rate-limited once**, then succeeded on retry.

## Not tested

- Real camera QR scan, real microphone clip kept as audio, SMS, WhatsApp, push delivery, Venmo/Zelle handoff.
- Apple and Google sign-in.
- Completing transfer or delete. Controls were present.
- Provider-side offline send from a second provider after walker removal.
- Home photo / room photo upload.
- Admin `/review`.
- Second-device Venmo reload with empty local storage.
- Applying the four new migrations.

## Verdict

With the five round-1 branches combined, the joint home can sign up, add a home, invite helpers and a co-owner, keep helpers Active after QR, message live in both directions, book, confirm, accept a different time, cancel from either side, check in and out, attach a proof photo, restock to owner Today, and remove access.

Still failing or incomplete on this unmigrated live backend:

- Provider profile rate stays `$0/hr` after the owner sets `$41/hr` (**depends on `20261223182000` / `20261223183000`**).
- Clock-out and owner invoice show `$0.00` (observed; follows that rate).
- Provider proposal does not reach the owner.
- Deleted or cancelled confirmation pages still offer **Confirm** until tapped; the tap is then refused.
- Invoice Send leaves the owner wallet on **Held in draft**.
- Request reschedule did not show a new card on the walker thread.
- Agenda duplicated the cleaner visit. Emergency sheet duplicated the shutoff row.
- `npm test` is 429/430 because live confirmation preview returns `no` without a visit row (**depends on unapplied `20261223180000`**).

Evidence screenshots are in `verify/pr207-r1-joint/evidence/`. Raw flow dumps are in `verify/pr207-r1-joint/results.json`.
