# PR 207 round 1 backend verification

Date: 2026-12-23
Repo: `4lex-4shaw/homebook-prototype`
Branch reviewed: `fix/pr207-r1-combined` at `9ff80346f19ea72ff563d5972ffc7a46ee598183`
Notes branch: `verify/pr207-r1-backend`
Live project: `ffhmsxgqzmljpyyidfrz` (`homebook-feedback`)
Main frontend: `origin/main` at `f082630`

This verification did not apply, revert, or alter live schema, live migration history, or live data. Live reads used `list_migrations` and read-only SQL. The four follow-up migrations were applied only on a local PostgreSQL 16 database that stubbed Supabase `auth`, `storage`, `extensions`, `vault`, and `supabase_realtime`.

Follow-up files, none of which are in live history:

- `supabase/migrations/20261223180000_confirm_live_revoke_proposal_limits.sql`
- `supabase/migrations/20261223181000_helper_invite_accept_reuse.sql`
- `supabase/migrations/20261223182000_provider_rate_accepted_visit.sql`
- `supabase/migrations/20261223183000_provider_own_payout_pull.sql`

Live still ends at `20261223155346` / `e2e_sync_confirm_invoice_proposal`. Live `confirmation_revoke` is still executable by `anon`. Live `provider_pull` still strips `rate`, `venmo`, `zelle`, and `bio`.

## Summary

| Check | Result |
|---|---|
| 1. Migrations apply in order; versions unique | PASS |
| 2. Confirmation links | PASS |
| 3. `confirmation_revoke` grants and legitimate revokes | PASS |
| 4. Proposal update limits | PASS |
| 5. `provider_pull` own payout fields and privacy | PASS |
| 6. Helper invite acceptance/reuse and visit saves | FAIL |
| 7. Main and PR frontend compatibility | PASS |
| 8. Permissions, grants, cross-home isolation | FAIL |
| 9. `npm test` and `npm run build` | FAIL |
| 10. Later apply steps, including history reconciliation | Documented, not performed |

Problems that need a fix before or with apply:

1. `accept_magic_invite` still lets a second signed-in account reuse an already accepted helper token and join as the same `sp_id`.
2. `household.provider_can_write_visit` no longer checks visit ownership. A provider on the home gets `true` for another provider's visit id.
3. Live `npm test` still fails the confirmation preview case because the four migrations are not on live. After apply, that live failure should clear; it was reproduced locally as pending.

## 1. Do the four migrations apply cleanly in order on top of 20261223160000, and are their versions unique?

**PASS**

Local apply order was every repo migration through `20261223160000_e2e_sync_confirm_invoice_proposal.sql`, then:

1. `20261223180000_confirm_live_revoke_proposal_limits.sql`
2. `20261223181000_helper_invite_accept_reuse.sql`
3. `20261223182000_provider_rate_accepted_visit.sql`
4. `20261223183000_provider_own_payout_pull.sql`

Each file finished with `ON_ERROR_STOP=1` and no error. `ls supabase/migrations` has 46 files and 46 unique version prefixes. The four new versions are absent from live `supabase_migrations.schema_migrations`.

Local bootstrap had to recreate objects that live already had before the first repo file: feedback ticket tables, `public.is_reviewer()`, `public.app_reviewers`, and publication `supabase_realtime`. Those stubs are not part of the four follow-ups.

## 2. Confirmation links

**PASS**

Local evidence after the four migrations:

| Case | Result |
|---|---|
| Token created, visit row not saved yet, `confirmation_preview` | `pending` |
| Early `confirmation_yes` in that window | `yes`; `confirmation_status` became `yes`, not `no` |
| Preview still `pending` after the awaiting visit was later pushed, before Confirm | `pending`, then Confirm returned `yes` |
| Saved visit `cancelled` | preview `no`; yes persisted `no` |
| Saved visit with `deleted_at` set | preview `no`; yes persisted `no` |
| Appointment `kind = 'appointment'`, `confirmStatus = 'awaiting'` | preview `pending`; yes `yes` |
| Main-style appointment with neither `status` nor `confirmStatus` | preview `pending` |
| Cancelled appointment | preview `no`; status `no` |
| Deleted appointment | preview `no`; yes persisted `no` |

The earlier live bug is fixed in these functions: a missing visit or appointment no longer makes `household.confirmation_visit_live` return false. Early Confirm no longer kills the token. Cancelled and deleted visits and appointments stay unconfirmable.

Note: while the row is still unsaved, preview stays `pending`, and an early Confirm records `yes` rather than leaving the token pending. That matches the pre-`20261223160000` confirmation behavior and keeps main and the PR frontend able to finish the link.

## 3. `confirmation_revoke` can no longer be called by `anon`, and legitimate revokes still work

**PASS**

After `20261223180000`:

- `has_function_privilege('anon', 'public.confirmation_revoke(text,text,uuid)', 'execute')` = false
- anon `confirmation_revoke` by home id or by recovery key: `permission denied for function confirmation_revoke`
- owner, co-owner, and provider revoke by `p_home_id` set the confirmation to `no`
- owner revoke by recovery key only set the confirmation to `no`
- PR argument set `p_key`, `p_visit_id`, `p_home_id` worked for the signed-in owner
- outsider revoke by home id: `not allowed`
- provider revoke against another home: `not allowed`

Live still grants `anon` execute on `confirmation_revoke`. That remains true until these migrations are applied.

## 4. Proposal update limits for provider, owner, and co-owner

**PASS**

Local `update_home_message_proposal` results:

| Actor | Transition | Result |
|---|---|---|
| Provider on that thread | `pending` → `proposed` | allowed |
| Provider on that thread | `pending` → `accepted` | allowed |
| Provider on that thread | `proposed` → `accepted` | `not allowed` |
| Owner | `proposed` → `accepted` | allowed |
| Owner | `pending` → `accepted` | `not allowed` |
| Owner | `pending` → `declined` | allowed |
| Co-owner | `pending` → `accepted` | `not allowed` |
| Co-owner | `proposed` → `accepted` | allowed |
| Owner | rewrite an `accepted` proposal | `not allowed` |
| Provider A | update provider B's thread | `not allowed` |
| Outsider | update | `not a member` |
| anon | execute | `permission denied` |

These limits match the PR `ProposalCard`: the provider accepts or proposes while the request is `pending`; the owner or co-owner accepts after times are `proposed`.

## 5. `provider_pull` own rate, Venmo, Zelle, and bio

**PASS**

Provider A pull of home A returned that provider's row with `rate: 41`, `venmo: pat-a-venmo`, `zelle: pata@pay.test`, `bio: Evenings A`. The `notes` key was stripped. Provider B's row was absent. Provider B saw only `pat-b-venmo` and not provider A's row.

Also held:

- owner-private note with empty `providerIds` was omitted
- house-wide note was returned
- visit `confirmProfile` was stripped
- wifi body was blank outside the visit window
- provider pull of home B: `not a member`
- owner `provider_pull`: `not a member`
- anon execute: `permission denied`

`20261223182000` and `20261223183000` install the same `provider_pull` body, so the later file does not put the payout fields back behind the old strip list.

## 6. Helper invite acceptance and reuse, and `provider_visit_save`

**FAIL**

Working as intended:

- Creating a second invite for the same contact revoked the first open invite. `list_helper_invites` returned one row for that contact.
- The revoked token failed with `invite ended`.
- The current token accepted and created provider membership `sp-h2`.
- After join, that contact disappeared from `list_helper_invites`.
- A new `create_magic_invite` for the joined `sp_id` failed with `already joined`.
- The same helper could call `accept_magic_invite` again with the accepted token.
- Accepting the current token also marked a leftover open invite with the same contact accepted (`open leftover count=0`).
- Provider A could create accepted visit `visit-accept-a` with start and end; stored `spId` was `sp-a`.
- Provider A could not create a visit with `spId = sp-b`, could not save provider B's existing visit, could not save a visit on home B, and an outsider could not save.
- Main-style check-in on existing `visit-a-live` returned `{ok: true}` and stored `checkedInAt`.

Failure:

- After helper `6666...` accepted token for `sp-h2`, a different signed-in account `8888...` called `accept_magic_invite` with the same token. The call returned `{ok: true, sp_id: sp-h2}` and inserted a second provider membership with `sp_id = sp-h2`.

Live `accept_magic_invite` already lacks an `accepted_at` / `accepted_by` guard, so this reuse hole is not new. The follow-up migration still leaves it in place. Invite reuse should let the same helper reopen the link. It should not let a second account join as that provider.

## 7. Compatibility with main `f082630` and the PR frontend

**PASS**

Main and the PR both still call `settleConfirmations` before `homePush`. After these migrations, a confirmation created in that window previewed `pending`, and `confirmation_yes` succeeded.

Main chat: `post_home_message` without `p_proposal` stored `Main chat body`. `list_home_messages` returned it to the owner and to the provider. Anon post was denied.

Main visit save: full visit JSON check-in on an existing visit succeeded.

Main confirmation links: preview and yes signatures are unchanged and remain executable by `anon` and `authenticated`. Appointment rows are now valid confirmation targets, which main needs because `settleConfirmations` also creates tokens for appointments.

Main does not call `confirmation_revoke` or `update_home_message_proposal`. Tightening those grants does not break main.

PR frontend: `confirmationRevoke` sends `p_key`, `p_visit_id`, and `p_home_id`. That succeeded for a signed-in owner. PR `confirmYes.tsx` treats preview `no` as an invalid link; cancelled and deleted rows still return `no`. PR chat sends `p_proposal` and later `update_home_message_proposal`; those signatures remain.

This check used the current source of both frontends against local RPCs. It did not boot the GitHub Pages main bundle in a browser against a local API.

## 8. Permissions and grants; no cross-home reads or writes

**FAIL**

Grants after the four migrations:

| Function | Execute |
|---|---|
| `public.confirmation_preview(text)` | `anon`, `authenticated` |
| `public.confirmation_yes(text)` | `anon`, `authenticated` |
| `public.confirmation_revoke(text, text, uuid)` | `authenticated` only |
| `public.update_home_message_proposal(uuid, text, jsonb)` | `authenticated` only |
| `public.provider_pull(uuid)` | `authenticated` only |
| `public.provider_visit_save(uuid, jsonb)` | `authenticated` only |
| `public.create_magic_invite(...)` | `authenticated` only |
| `public.accept_magic_invite(text)` | `authenticated` only |
| `public.list_helper_invites(uuid)` | `authenticated` only |
| `public.post_home_message(...)` | `authenticated` only |
| `public.list_home_messages(text, uuid)` | `authenticated` only |
| `household.confirmation_visit_live(uuid, text, text)` | owner only |
| `household.confirmation_record_live(...)` | owner only |
| `household.provider_can_write_visit(uuid, text)` | owner only |

Replaced public functions stayed `SECURITY DEFINER` with `search_path = ''`.

Cross-home checks that held:

- home B pull did not return home A records
- outsider `home_pull` of claimed home A failed
- outsider `list_home_messages` and `list_helper_invites` failed
- provider `create_magic_invite` failed
- provider could not `provider_pull` or `provider_visit_save` on the other home

Failure:

- After setting `request.jwt.claim.sub` to provider A, `household.provider_can_write_visit(home A, 'visit-b-live')` returned `true`, and the same helper also returned `true` for a missing visit id.
- The previous helper required the visit row to exist and belong to the caller, unless the caller was a home admin.
- `provider_visit_save` no longer calls this helper and still blocked provider A from writing provider B's visit. The replaced helper is still wrong, and any later caller would inherit that hole.

The second-account invite reuse in check 6 is also a cross-account write on the same home.

## 9. `npm test` and `npm run build`

**FAIL**

`npm run build` succeeded (`tsc -b && vite build`).

`npm test` on this branch used `.env`, which points at live `https://ffhmsxgqzmljpyyidfrz.supabase.co`. Result: 429 passed, 1 failed.

Failed test: `src/lib/household.remote.test.ts` `books a visit only after the provider token is answered YES`. It created a confirmation for `visit-yes` without inserting a visit row, expected preview `pending`, and received `no`. That is the current live `20261223155346` behavior. The same case returned `pending` on the local database after the four migrations.

`npm test` could not be pointed at the local database: this environment has PostgreSQL only, not PostgREST or GoTrue, so the app's Supabase client cannot talk to local Postgres. Unit tests that do not call live all passed.

Until the four migrations are applied, live `npm test` will keep failing that confirmation case.

## 10. Exact later apply steps, including migration-history reconciliation

These steps were not performed.

Live history and repo files do not share version numbers. Live records the already-applied E2E migration as `20261223155346` / `e2e_sync_confirm_invoice_proposal`. The repo file is `20261223160000_e2e_sync_confirm_invoice_proposal.sql`. Many earlier live versions also differ from repo filenames. A blind `supabase db push` from this repo can try to apply `20261223160000` again, and can also get confused by the other version skew.

Do this later, in order:

1. Confirm live is unchanged from this report: last history row is still `20261223155346` / `e2e_sync_confirm_invoice_proposal`, and none of `20261223180000`, `20261223181000`, `20261223182000`, `20261223183000` are present.
2. Confirm live `confirmation_revoke` is still granted to `anon`, and live `provider_pull` still contains `r.payload - 'notes' - 'rate' - 'venmo' - 'zelle' - 'bio'`.
3. Reconcile the already-applied E2E migration before any push:
   - Do not re-run `20261223160000` unless a dry check shows live is missing that SQL.
   - Insert the repo version as applied, without executing the file again:

```sql
insert into supabase_migrations.schema_migrations (version, name)
values ('20261223160000', 'e2e_sync_confirm_invoice_proposal')
on conflict (version) do nothing;
```

   - Leave `20261223155346` in history. Do not delete it. The CLI needs the repo version present so it does not treat `20261223160000` as pending.
   - If using the CLI instead of SQL: `supabase migration repair --status applied 20261223160000`.
4. Apply the four follow-ups in this exact order, one file at a time, and stop if any file errors:
   1. `20261223180000_confirm_live_revoke_proposal_limits.sql`
   2. `20261223181000_helper_invite_accept_reuse.sql`
   3. `20261223182000_provider_rate_accepted_visit.sql`
   4. `20261223183000_provider_own_payout_pull.sql`
5. After each file, insert or otherwise record that same version in `supabase_migrations.schema_migrations` if the apply path did not do it.
6. After all four:
   - `confirmation_revoke` execute is revoked from `anon` and granted to `authenticated`
   - `confirmation_preview` and `confirmation_yes` remain executable by `anon` and `authenticated`
   - `provider_pull` returns `payload - 'notes'` and no longer strips `rate`, `venmo`, `zelle`, or `bio`
   - a confirmation whose visit row is not saved yet preview `pending`
   - `npm test` confirmation preview case should pass against live
7. Do not apply `20261223160000` a second time as part of this rollout unless step 3 was skipped and a catalog check shows the 10-argument `post_home_message` is missing. The file is mostly idempotent, but it also drops the old 9-argument `post_home_message`.

Preferred apply path: SQL editor or `psql` for the four files, plus the history insert in step 3. Use `supabase db push` only after a full live-versus-repo history map, not only the `20261223155346` / `20261223160000` pair.
