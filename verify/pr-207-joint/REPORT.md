# Joint verification of PR #207

Joint run of draft PR #207 (`cursor/fix-v3-e2e-bugs-cae8` at `aace778`) with every fix present together. This is verification only. Application code was not changed. The live Supabase project `ffhmsxgqzmljpyyidfrz` was not migrated.

## Build

- Branch under test: `cursor/fix-v3-e2e-bugs-cae8` (`aace778a64997d8f242c8d59268b027c1eaa47d7`)
- Served locally from `npm run build` + `npm run preview` at `http://127.0.0.1:4173/homebook-prototype/`
- `npm test`: **413 passed, 1 failed** (PR text said 414 passed)
  - Failed: `src/lib/household.remote.test.ts` › `books a visit only after the provider token is answered YES`
  - Expected `preview.status` `pending`, received `no`
  - Cause: live `confirmation_preview` now returns `no` when `confirmation_visit_live` finds no visit row. The remote test creates a confirmation without a visit record.
- `npm run build`: succeeded

## Test home and accounts

New home only: **77 HB Joint Test**, later nicknamed **77 HB Joint Nick**, address `77 HB Joint Test, Apt 1, Brooklyn, NY 11201`.

The existing home **77 HB Test Lane** and its accounts were not used.

| Role | Account |
|---|---|
| Owner | `alex.forshaw+hbjt-owner-1798043796@gmail.com` |
| Co-owner | `alex.forshaw+hbjt-coowner-1798043832@gmail.com` |
| Cleaner | `alex.forshaw+hbjt-cleaner-1798043832@gmail.com` |
| Walker Two | `alex.forshaw+hbjt-walker2-1798043832@gmail.com` |
| Walker One | `alex.forshaw+hbjt-walker1b-1798044604@gmail.com` |
| Outsider (same address) | `alex.forshaw+hbjt-outsider-1798043832@gmail.com` |

Sign-up used the real Create new account screen and the real confirmation email. Confirmation mail landed in Gmail Spam. The emailed link redirects to GitHub Pages; the same browser session opened the local PR build with the returned auth code. No mocked backend.

## Flows

| Flow | Result |
|---|---|
| Sign-up, owner and provider | PASS with issues |
| Sign-in screen | PASS with issues |
| Password reset | PASS (Forgot password is present; reset mail not completed) |
| Add home (signed-in) | PASS |
| Second account adds the same address | PASS |
| Email helper invite and accept (Pat) | FAIL |
| In-person QR invite and code entry | PASS with leftover copy |
| Co-owner invite and accept | PASS |
| Remove co-owner / remove provider | PASS (co-owner removed; provider removal not repeated after that) |
| Messaging owner and provider | PASS |
| Chat "save as instruction" | PASS |
| Voice message button in chat | PASS |
| Notes: create, photo, room, search, delete | PASS (search found the note; house list stayed collapsed) |
| New note Photo/Video buttons | PASS |
| Provider note proposal and approval | PASS |
| 1-time note | PASS |
| 1-time vendor pass | PASS |
| Booking a slot and provider confirm | PASS |
| "Request a different time" and "Request reschedule" | PASS |
| New, recurring (weekly) and edited schedule event | PASS |
| Delete schedule event | PASS |
| Owner cancels visit | PASS |
| Provider cancels unconfirmed visit | PASS |
| Check-in, checklist, proof photo, check-out | PASS for check-in/checklist/check-out; proof photo FAIL |
| Visit feedback and voice memo | PASS (Feedback section present after checkout; voice memo on the visit not separately recorded) |
| Restock ("Running low") | FAIL |
| Invoice, wallet, payment, receipt scan, cancel fee | FAIL |
| Notifications | PASS |
| Emergency contacts | PASS |
| Home nickname and profile | PASS |
| Provider edits own profile | PASS |
| Owner edits provider rate | PASS on owner and co-owner; provider profile still `$0/hr` |
| Household member (pet) | FAIL |
| Account recovery, sign out, transfer, delete | PASS (controls present; transfer and delete not executed) |
| Offline note and message | PASS |
| Turn on alerts | PASS (control present; headless delivery not proven) |
| App feedback form | PASS (empty; not submitted) |
| Desktop owner pages | PASS |

### Flow notes

**Sign-up / sign-in.** Fields start empty. Sample code `482916` no longer enters a home. After the link is sent, **Verify & Continue** does nothing. The 6-digit boxes stay on screen, but the email contains a confirmation link and no code, and the alternate code control is hidden. Provider sign-up after the email link landed on **Add your home**, the owner onboarding step. Confirmation mail was rate-limited after several parallel sign-ups (`Too many confirmation emails were sent recently`).

**Invites.** Helper invite links opened the real home packet. Invite email often failed with `email rate limit exceeded`. After accept, People first showed **Active**. Later, **Show QR Code** created a new pending invite for Walker Two and flipped that walker back to **Invited**. Walker One also stayed **Invited** after accepting. Cleaner stayed **Active**. Invite QR/scan still shows `Added alongside your 3 other active client homes.` Co-owner invite URL pointed at `https://4lex-4shaw.github.io/homebook-prototype/#/invite/...`.

**B1.** After delete, both the old and new confirmation links showed `This confirmation link isn't valid.` The weekly event left the agenda.

**B2.** Walker thread showed **Booking request · waiting on a reply** and **Accept Thu, Dec 24 · 9:00 AM–10:00 AM**. Owner showed **Request sent** and **Waiting for HB Joint Walker Two to accept or send other times.** One owner bubble briefly said **Only on this device**. Confirmation URLs were readable on the owner green bubbles.

**B3 / owner cancel.** After reload, both sides showed **Cancelled visits don't take feedback.** The header still said **LIVE**.

**Check-in.** Cleaner checked in, completed the checklist, and checked out. Owner visit showed **Here now**, then **Checked out**. Clock-out used `0.25h × $0.00/hr`. Proof photo **Add photo** did not open a file chooser in this headless run.

**Restock.** Running low was tapped during the live visit. Owner Today still said **Nothing waiting.**

**Invoice.** Sample wallet amounts were gone. Owner wallet showed **INVOICES TO PAY (1)**, **HB Joint Cleaner · 1 Visits**, **Held in draft**, **Pay $0.00**. Amount stayed $0 because the provider profile still showed `$0/hr` after the owner set `$41/hr`. Receipt scan and Venmo/Zelle were not completed.

**Pet.** **JointPet** saved. The row still used sample copy: `Shiba Inu (3 yrs)`, `Green harness · Evening allergy pill`, `4 Notes`.

**Notes.** Search found **Joint kitchen note**. The same saved instruction later appeared more than once on the cleaner visit packet.

## Sync matrix

"Live" means an already open screen changed without reload.

| Object | Owner to SP | SP to owner | Co-owner | Live vs reload and latency |
|---|---|---|---|---|
| Chat message | PASS | PASS | PASS both ways | Live. About 5 ms owner to SP and 4 ms SP to owner in this run |
| Offline message | PASS, delivered after reconnect | not rechecked as a separate SP-offline send | not rechecked | Seen after reconnect |
| Booking / new event | PASS | n/a | visit visible on co-owner home at accept | After booking |
| Event time and title edit | PASS | n/a | not rechecked after edit | Agenda after edit |
| Event delete | PASS; confirmation links dead | n/a | not rechecked after delete | After reload of agenda and yes-link |
| Different-time / reschedule request | PASS, Accept card on walker | walker can answer | owner card present | After send |
| Visit confirm | n/a | PASS | not rechecked | Owner visit updated |
| Cancel by owner | PASS | n/a | not rechecked | After reload; cancelled copy on both sides |
| Cancel by SP | n/a | PASS | not rechecked | After reload; cancelled copy on walker |
| Check-in and checklist | n/a | PASS | not rechecked | Owner visit showed Here now |
| Check-out | n/a | PASS | not rechecked | Owner visit showed Checked out |
| Proof photo | n/a | FAIL / could not attach | not tested | Add photo did not open a file chooser |
| Visit feedback, voice memo | PASS for Feedback section | n/a | not rechecked | After checkout |
| Notes (create, delete) | PASS | proposal PASS | delete not rechecked | Cleaner packet saw the note live and after reload |
| Room and home photo | COULD NOT TEST | n/a | COULD NOT TEST | Photo upload UI not completed in two attempts |
| Restock | n/a | FAIL | not tested | Owner Today still Nothing waiting |
| Emergency contact | PASS | n/a | PASS | Co-owner saw Joint water shutoff |
| Home nickname | PASS, provider header/thread used 77 HB Joint Nick | n/a | PASS | After save |
| Provider rate | FAIL, SP profile stayed $0/hr | n/a | PASS, co-owner saw $41/hr | After reload |
| Provider profile (payout handle) | n/a | PASS, Venmo saved as hb-joint-cleaner | n/a | After save |
| Invoice and payment | FAIL, owner sees draft $0.00 | FAIL, clock-out $0.00/hr | not tested | Owner wallet after checkout |
| Notifications | PASS, alerts listed visit updates | PASS, cleaner alerts listed messages | not tested | After the joint actions |
| Access removal | PASS | n/a | PASS | Co-owner open screen showed You no longer have access to this home |

## Joint-only interactions

1. **Show QR after accept reopened a pending invite.** Opening In-person QR for an already-accepted walker created a new live invite and flipped that walker from Active back to Invited. That blocked later walker booking until the profile was opened again.
2. **Rate edit did not reach the provider clock-out.** Owner and co-owner showed `$41/hr`. Cleaner profile and clock-out stayed `$0/hr`, so the invoice that synced to the owner was `$0.00`.
3. **QR invite and B17 interacted.** After the QR reinvite, People listed pending invites and Invited badges for walkers who had already joined. Cleaner stayed Active.
4. **Saved notes duplicated on the provider packet.** After save-as-instruction, proposal approval, and later visits, the cleaner packet listed `please do the kitchen first` and `Joint kitchen note` more than once.
5. **Cancelled and checked-out visits kept a LIVE header.** Status chips updated (`Scheduled`, `Here now`, `Checked out`, cancelled feedback copy), but the title still said `· Live`.
6. **Parallel confirmation mail hit the project rate limit.** The joint signup burst caused `Too many confirmation emails` / `email rate limit exceeded` on later invites. Invite links still worked when copied from the UI.
7. **Live confirmation check broke the existing remote unit test.** `confirmation_preview` now returns `no` unless a matching visit row exists, so `npm test` is 413/414.

## Not tested

- Phone overflow sweep, single-item bug checks, and backend regression: assigned to other agents.
- Completing Forgot password, transfer, or delete: controls were present; those destructive or mail-complete steps were not finished.
- Real camera QR scan, real microphone capture, SMS, WhatsApp, push delivery, Venmo/Zelle: headless browser.
- Apple and Google sign-in.
- Admin `/review`.
- Home photo / room photo sync: upload UI not completed in two attempts.
- Provider-side offline send.
- A second walker joint booking after Walker One joined: Walker One accepted the packet, then People still showed Invited.
- Decline invite, Ordered/Restocked, Report issue, language switching.

## Verdict

With every PR #207 fix in place, the joint home can sign up, add a home, invite helpers and a co-owner, message, book, confirm, answer a different-time request, kill deleted confirmation links, cancel from owner or provider, check in and out, and show real alerts. Remaining joint failures: walker Invited badges after QR reinvite, provider rate stuck at `$0/hr`, `$0` draft invoice, restock not reaching owner Today, proof photo attach, pet sample copy, leftover LIVE headers, and `npm test` 413/414.
