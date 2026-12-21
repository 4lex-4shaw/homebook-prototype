# Homebook overhaul plan (Phases 1–4)

Grounded in `main` at the start of this work (`e32cb76`). Phase 0 + Phase 1 are executed in this PR. Phases 2–4 are planned only.

North star: Homebook is the high-trust channel and shared household knowledge space between owners and helper staff. Every screen must pass the wet-hands / one-thumb test.

## Phase 1 (this PR) — de-prototype, IA, design system, schema

### Deletions

| File | Action |
| --- | --- |
| `src/lib/household.ts` | Remove `isDoorCode` / `deviceOnly` body-stripping in `notePayload` and `applyProviderView`. Door codes sync with the note body. Private owner notes stay hidden from helpers. |
| `src/lib/images.ts` | Stop writing resized JPEG data URLs into `localStorage`. Photos go through `src/lib/media.ts` (IndexedDB cache + Storage path). |
| `src/lib/audioStore.ts` | Keep IndexedDB as an **offline cache**, not the source of truth. Clips upload to Storage when a home is signed in. |
| `src/pages/onboarding.tsx` | Remove the 5-card wall, pre-login `InstallApp`, user-facing recovery-code claim, and unauthenticated “Start my home”. Sign-in + demo remain. |
| `src/components/InstallApp.tsx` | Remove from onboarding and the shell. Keep the module for later native/PWA settings. |
| `src/components/ThreadAccess.tsx` | Remove inline login gates from chat threads (`src/components/blocks.tsx`). |
| `src/lib/confirmVisit.ts` | Remove no-op `deliverYesRequest`. Stop injecting `#/yes/:token` copy-paste rituals into chat. |
| `src/lib/sms.ts` | Remove `hideDataDetectors` zero-width-space hacks. |
| `src/lib/honest.ts` | Remove apologetic disclaimers (`Nothing was texted`, `Marked paid on this phone`, `Photos stay on this phone`). |
| `src/pages/house.tsx` | Delete `SharePage` and `ExportPage`. Keep `PacketPage`. |
| `src/pages/voice.tsx` | Delete `/voice` and `/voice/:spId`. |
| `src/lib/transcribe.ts` | Remove `@huggingface/transformers` Whisper download. Transcription goes through the Edge Function stub + Web Speech fallback. |
| `src/pages/visits.tsx` | Fold list into unified Schedule. Keep `/visits/:id` detail. |
| `src/pages/calendar.tsx` | Fold into `src/pages/schedule.tsx`. `/calendar` redirects. |
| `src/components/AppFeedback.tsx` | Remove the floating tab from `App.tsx` and `Shell.tsx`. Support reporting moves to Account/Settings. |
| `src/components/FormActions.tsx` + `src/styles.css` | Remove mid-screen floating `.form-actions` when the keyboard is open. |
| `src/pages/knowledge.tsx` + `src/components/blocks.tsx` | Remove stacked `ProviderAssignment` + 15-chip `RelevanceEditor` + `WhyBlock` debug popups. |
| `package.json` | Remove `@huggingface/transformers`. Add `lucide-react` and `@fontsource/plus-jakarta-sans`. |

### Refactors

| File | Action |
| --- | --- |
| `src/lib/types.ts` | Unify `Visit` (booking, recurring, ad-hoc). Keep `Appointment` only as a migration source. `State.appointments` stays for one load cycle, then is emptied after merge into `visits`. |
| `src/data/load.ts` | Migrate stored appointments into visits on load. Strip `data:` photo URLs from persisted state. |
| `src/lib/householdCache.ts` | Same migration + photo strip for real homes. |
| `src/lib/store.tsx` | `saveAppointment` writes a unified `Visit`. Persist without base64 photos. |
| `src/lib/calendar.ts` | Recurrence expansion runs on `Visit`. |
| `src/lib/inbox.ts` | Stop fabricating “Confirmation link, not sent as a text” bubbles. |
| `src/lib/homeNotes.ts` | `handoffBody` returns the real note body for assigned helpers. |
| `src/shells/nav.ts` | 5-tab owner + helper IA with lucide icon ids. Inbox is tab 2. |
| `src/components/Shell.tsx` | 5-tab translucent bar, badges, safe-area, settings entry, no floating feedback. |
| `src/App.tsx` | New routes: `/house`, `/schedule`, `/people`, `/sp/homes`, `/settings`. Redirects from `/knowledge`, `/calendar`, `/visits`, `/providers`, `/sp/clients`. Gate `/review`. |
| `src/pages/home.tsx` | Owner Today: live status, pending approvals, `+ Message` / `+ Note` / `+ Visit`. |
| `src/pages/work.tsx` | Helper Today hero, Homes list, Pay as a primary tab. |
| `src/pages/knowledge.tsx` | House surface: vault strip, room guide, emergency sheet, `VisibleToSelector`. |
| `src/pages/messages.tsx` | Inbox as a primary tab. |
| `src/pages/people.tsx` | People roster (Phase 2 adds Magic Invite). |
| `src/styles.css` | Warm Architectural Hospitality tokens, dark mode, 22/17/15/12.5 type scale, safe-area, keyboard. |
| `src/components/ui.tsx` | Skeleton, status chips, sheet primitives, sans page titles. |
| `src/main.tsx` | Plus Jakarta Sans. |
| `index.html` | Theme color `#123C35`. |
| `vite.config.ts` | Drop transformers exclude. PWA theme tokens. |
| `playwright.config.ts` | iPhone 390×844 and desktop 1280×800 projects. |

### New files

| File | Purpose |
| --- | --- |
| `docs/OVERHAUL_PLAN.md` | This plan. |
| `src/lib/visit.ts` | Appointment → Visit migration, recurrence, conflict helpers. |
| `src/lib/media.ts` | Photo/voice cache + Storage upload architecture. |
| `src/lib/vault.ts` | Client vault window checks (demo + signed-in homes). |
| `src/lib/permissions.ts` | Helper visibility: private notes, other helpers’ pay, vault windows. |
| `src/lib/devReview.ts` | `VITE_ENABLE_DEV_REVIEW` gate. |
| `src/lib/visibleTo.ts` | Silent audience suggestion + selector model. |
| `src/components/VisibleToSelector.tsx` | Unified visual audience control + Preview as helper. |
| `src/pages/schedule.tsx` | Unified Agenda / Week / Month. |
| `src/pages/settings.tsx` | Account, support report, backup without recovery codes. |
| `src/pages/houseHome.tsx` | House tab composition (vault + rooms + emergency). |
| `supabase/migrations/20261221010000_unified_visits_storage_vault.sql` | Unified visit payload notes, private Storage buckets, vault table + RLS. **Apply after merge. Do not run against production from this agent.** |
| `supabase/functions/transcribe-voice/index.ts` | Transcription + translation Edge Function stub for Phase 4 wiring. |
| Tests | `visit.test.ts`, `visibleTo.test.ts`, `permissions.test.ts`, `devReview.test.ts`, updated household/nav/security/e2e. |

### Routes after Phase 1

Owner tabs: `/` Today, `/messages` Inbox, `/house` House, `/schedule` Schedule, `/people` People.

Helper tabs: `/sp` Today, `/messages` Inbox, `/sp/homes` Homes, `/sp/schedule` Schedule, `/sp/payments` Pay.

Kept: `/visits/:id`, `/knowledge/:id`, `/packet/:kind`, `/book/:spId`, `/backup` (settings), `/settings`, `/yes/:token` (legacy confirm, no copy-paste UI), auth routes.

Removed from nav and deleted as pages: `/share`, `/export`, `/voice`, `/voice/:spId`.

Gated: `/review` only when `VITE_ENABLE_DEV_REVIEW=true`.

### Supabase migrations to apply after merge

1. `supabase/migrations/20261221010000_unified_visits_storage_vault.sql`
   - Private buckets `homebook-media` and `homebook-vault`.
   - `household.vault_secrets` with visit-window RLS.
   - `provider_pull` stops blanking assigned door-code note bodies; still hides private owner notes and other helpers’ pay.
   - Appointment records remain readable; clients migrate them into visits.

Do **not** apply from this agent. Apply in the Supabase SQL editor or CLI after the PR merges.

---

## Phase 2 (merged)

| File | Action |
| --- | --- |
| `src/pages/onboarding.tsx` | Passwordless 15-second start: magic link / OTP, then home name. |
| `src/lib/account.ts` | Magic-link session helpers. |
| `src/pages/people.tsx` | 1-tap Magic Helper Invite. |
| `supabase/functions/invite-provider/index.ts` | Invite without password setup wall. |
| New `src/pages/vendorPass.tsx` | Temporary vendor web pass (time-boxed, no account). |
| `src/lib/joinHome.ts` | Co-owner parity: same Today/House/Schedule/People as owner. |
| `supabase/migrations/*_co_owner_parity.sql` | Co-owner RLS equal to owner except transfer/delete. |
| `src/components/ThreadAccess.tsx` | Delete the file once invites no longer need in-thread auth. |

## Phase 3 (this PR)

| File | Action |
| --- | --- |
| `src/pages/houseHome.tsx` | Encrypted Access Vault UI (door/lockbox, Wi-Fi QR, alarm) with PIN / biometric unlock + timeout. |
| `src/lib/vault.ts` + `src/lib/vaultCrypto.ts` | Client AES-GCM encrypt/decrypt; helpers only inside visit windows. |
| `src/pages/houseHome.tsx` + hotspot components | Spatial room-by-room guide with photo hotspots and 15s clips. |
| `src/pages/emergency.tsx` | Offline Emergency Shutoff Sheet, cached per home. |
| `src/lib/media.ts` | Private `homebook-media` upload + offline cache fallback. |
| `supabase/functions/translate-content/index.ts` | Auto-translation with DB/local cache and demo fallback. |
| `src/pages/messages.tsx` | Auto-translated threads with Show original. |
| `supabase/migrations/20261221180000_phase3_vault_rooms_emergency_translate.sql` | Hotspots, clips, shutoffs, translation cache, visit-window vault settings. **Apply after merge.** |

## Phase 4 (this PR)

| File | Action |
| --- | --- |
| `src/pages/messages.tsx` + `ThreadView` | Photo markup, hold-to-record voice, reactions, Seen receipts, structured cards, Save as House Rule. |
| `src/pages/visits.tsx` + `LiveVisitPanel` | Check-in / check-out, visit checklist, photo proof, Before You Leave. |
| `src/pages/work.tsx` | Helper Today: 2-tap Running low / Report issue. |
| `src/pages/home.tsx` + `houseHome.tsx` | Live visit banner and Restock & Fix Queue. |
| `src/pages/people.tsx` + `work.tsx` | Receipt reimbursements, Venmo/Zelle/Apple Cash handoff. |
| `src/lib/native/*` | Capacitor camera, filesystem, share, and push with web fallbacks. |
| `supabase/migrations/20261221200000_phase4_inbox_visits_restock_pay.sql` | Reactions, reads, media, live visits, issues, reimbursements, pay. **Apply after merge.** |

## Verification for Phase 1

- `npm run build`
- `npx vitest run`
- `npx playwright test` on iPhone 390×844 and desktop 1280×800
- Screenshots: Owner Today, Owner Inbox, Owner House, Owner Schedule, Helper Today, dark mode, keyboard-open form
