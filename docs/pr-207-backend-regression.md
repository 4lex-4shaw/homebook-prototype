# PR 207 backend regression check

Date: 2026-12-23
Live project: `ffhmsxgqzmljpyyidfrz` (`homebook-feedback`)
Main frontend: `origin/main` at `f082630`
PR branch: `cursor/fix-v3-e2e-bugs-cae8` at `aace778`
Live migration history name: `20261223155346` / `e2e_sync_confirm_invoice_proposal`
Repo file: `supabase/migrations/20261223160000_e2e_sync_confirm_invoice_proposal.sql`

This check did not apply, revert, or alter schema. Live RPC calls used four new test accounts and two temporary homes named `77 HB Backend Test` and `77 HB Backend Outsider`. Those homes were deleted after the checks. Other test homes were not used.

## 1. Does current main still work with the migrated functions?

### Chat send and receive — pass

Main `post_home_message` (`src/lib/homeMessages.ts`) sends `p_key`, `p_id`, `p_thread_id`, `p_sp_id`, `p_role`, `p_body`, `p_home_id`, `p_kind`, `p_media` and omits `p_proposal`. Live now has one overload:

`post_home_message(p_key, p_id, p_thread_id, p_sp_id, p_role, p_body, p_home_id, p_kind, p_media, p_proposal)` with `p_proposal` defaulting to null.

Live calls with the main argument set stored messages for owner, provider, and co-owner. `list_home_messages` returned all three bodies to each of those members and included the new `proposal` field. Main casts the list to `Message[]` and does not require `proposal`.

Anon `post_home_message` was denied. An outsider account listing the test home got `not a member`.

Main never writes `p_proposal` or `update_home_message_proposal`, so booking proposal state still does not sync across devices. That is a product gap, not an RPC break.

### Visit confirmation links — fail for main

`confirmation_preview(p_token)` and `confirmation_yes(p_token)` keep the same signatures and remain executable by `anon` and `authenticated`. Behavior changed: a pending token is treated as dead unless `household.confirmation_visit_live` finds a `kind = 'visit'` row whose status is `awaiting` or `scheduled`, and whose `confirmToken` matches when present.

Live evidence on `77 HB Backend Test`:

| Case | Result |
|---|---|
| Preview after the visit row exists, status `awaiting`, matching token | `pending` |
| `confirmation_yes` in that state | `yes`, profile returned |
| Preview after visit is `cancelled` | `no` |
| Preview when the confirmation exists and the visit row does not | `no`, while `confirmation_status` still returns `pending` |
| Preview after that missing visit is later pushed, and nobody tapped Confirm | `pending` again |
| `confirmation_yes` while the visit row is still missing | persists `no`; later visit push cannot revive the token |
| Appointment stored as `kind = 'appointment'` | preview `no`; `confirmation_yes` persists `no` |

Main `homeSync.tsx` calls `settleConfirmations` **before** `homePush`. `settleConfirmations` creates the confirmation token as soon as a local awaiting visit or appointment exists. A provider who opens the link in that window gets `status: 'no'`. Main `src/pages/confirmYes.tsx` still treats `status: 'no'` as a normal preview, still shows Confirm, and if Confirm is tapped while local state is still `awaiting`, it can call `applyYes` locally even though the server returned `no`.

Main also creates confirmation tokens for appointments (`src/lib/confirmVisit.ts`, `src/pages/calendar.tsx`). Appointments are stored as `kind = 'appointment'`. The live helper only looks at `kind = 'visit'`, so appointment confirmation links fail even after the appointment row is saved.

The PR frontend still settles confirmations before `homePush`. It does treat preview/yes `status: 'no'` as an invalid link.

`npm test` on the PR branch failed one live test for the same reason: `src/lib/household.remote.test.ts` creates a confirmation for `visit-yes` without inserting a visit row, then expects preview `pending` and received `no`. 413 passed, 1 failed. `npm run build` succeeded.

### Provider check-in, check-out, checklist, proof — pass

`provider_visit_save(p_home_id, p_visit)` signature is unchanged. Main sends the full visit JSON and only checks `error`. Live provider check-in, checklist, proof, and check-out all returned `{ok: true}`. Owner `home_pull` then showed `checkedInAt`, `checkedOutAt`, completed checklist, proof, and `status: completed`. An outsider save was denied with `not allowed`.

The migration also merges `feedback`. Main `saveFeedback` does not call `provider_visit_save`, so that additive field does not change main’s current save path.

## 2. Permissions and security

Unchanged and still in place:

- `post_home_message`, `list_home_messages`, `provider_visit_save`: `SECURITY DEFINER`, `search_path = ''`, execute granted to `authenticated`, not `anon`.
- `confirmation_preview` and `confirmation_yes`: still `SECURITY DEFINER`, still executable by `anon` and `authenticated`. That matches the pre-migration confirmation-link design.
- `household.confirmation_visit_live`: `SECURITY DEFINER`, execute revoked from `public`, `anon`, and `authenticated`.
- Chat membership checks still block non-members. Provider visit writes still require `provider_can_write_visit`.

Changed or new:

- New `public.confirmation_revoke(p_key, p_visit_id, p_home_id)` is `SECURITY DEFINER` and **granted to `anon` and `authenticated`**. If `p_home_id` is set, the caller must be signed in and be a home admin or a provider on that home. If `p_home_id` is null, possession of the household recovery key is enough, with no `auth.uid()` check and no `require_owner` check. Live: anon revoke with the test home key succeeded and the confirmation preview became `no`. Anon revoke by home id was denied (`sign in first`). An outsider revoke by home id was denied (`not allowed`). A provider on the home could revoke a confirmation by home id.
- New `update_home_message_proposal`: authenticated only. Any customer or co-owner member can rewrite any message proposal in the home. A provider can rewrite proposals on their own `sp_id` thread, including messages they did not author. Live provider update succeeded.
- New `provider_invoice_save`: authenticated only. Home admin or matching provider. Writes `household.records` as `kind = 'note'`. Outsider denied.
- New `provider_profile_save`: authenticated provider only. Merges `phone`, `venmo`, `zelle`, and `email` onto that provider’s record. Owner denied.

No evidence that the migration opened cross-home reads. Isolation checks with the outsider account failed closed.

## 3. Rollback

Rollback is possible. It was not performed.

Previous definitions, all on `origin/main`:

| Object | Previous definition | Rollback action |
|---|---|---|
| `public.post_home_message` | `20261222193000_message_media_and_voice.sql`, 9 args ending in `p_media jsonb`, grants to `authenticated` only | Drop the 10-arg function, recreate the 9-arg function, restore grants. `CREATE OR REPLACE` cannot shrink the signature. |
| `public.list_home_messages` | `20261222211000_chat_author_display_names.sql`, `VOLATILE`, no `proposal` field | `CREATE OR REPLACE` the previous body and keep existing grants |
| `public.confirmation_preview` / `confirmation_yes` | `20261211203000_invite_profile.sql`, no visit-liveness check | `CREATE OR REPLACE` the previous bodies. Grants were not restated by this migration and remain `anon`, `authenticated`. |
| `public.provider_visit_save` | `20261222192000_provider_writes.sql`, no `feedback` merge | `CREATE OR REPLACE` the previous body |
| `household.home_messages.proposal` | column absent | Optional `DROP COLUMN` after the old functions are restored. Dropping it deletes stored proposals. |
| New functions | none | `DROP FUNCTION` `household.confirmation_visit_live(uuid, text, text)`, `public.confirmation_revoke(text, text, uuid)`, `public.update_home_message_proposal(uuid, text, jsonb)`, `public.provider_invoice_save(uuid, jsonb)`, `public.provider_profile_save(uuid, jsonb)` |

Suggested order: restore the four replaced public functions, drop and recreate `post_home_message`, drop the five new functions, then drop `proposal` only if a full schema rollback is required.

Live history records this change as version `20261223155346`, while the repo file is `20261223160000`. A later `supabase db push` from the repo may try to apply the file again unless history is reconciled. The SQL uses `CREATE OR REPLACE` and `ADD COLUMN IF NOT EXISTS`, so a second apply would be mostly idempotent, but `DROP FUNCTION` of the 9-arg `post_home_message` would no-op after the first apply.

## Local PR branch checks

- `npm test`: 413 passed, 1 failed (`household.remote.test.ts` confirmation preview expected `pending`, got `no`)
- `npm run build`: succeeded
