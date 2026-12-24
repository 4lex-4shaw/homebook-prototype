# Accounts

Sign-in uses Supabase Auth email and password. A signed-in person can start a home, which creates the household and claims it, or paste a recovery code from a home that was started before accounts.

`public.claim_home` and `public.my_homes` live in `supabase/migrations/20261215142303_accounts.sql`. Until that migration is applied on project `homebook-feedback`, claiming fails and the phone-only start path still works.

## What Alex needs to do

1. Open the Supabase SQL editor for `homebook-feedback` and run the migration file `supabase/migrations/20261215142303_accounts.sql`.
2. In Authentication → Providers, Email must stay enabled. No other provider is required.
3. Grant the app-manager role to Alex only. Replace the email, then run:

```sql
insert into public.app_admins (user_id)
select id from auth.users where email = 'alex@example.com';
```

`public.is_reviewer()` is true only for rows in `app_admins`. That is the admin gate for the feedback queue. There is no household-manager role.

The recovery key is stored in `household.home_keys` so the same account can open the home on another phone. It is readable only through `my_homes`, which checks `auth.uid()`.

## Restore email and the installed app

The live restore email still contains a link only. Tapping that link opens the phone browser. Homebook holds the sign-in code when that browser did not start the restore, then shows a restore ticket. The installed app claims the ticket and finishes the session there. No email-template change is required for this handoff.

The native apps need a rebuild after the `homebook://restore` URL scheme is added. The home-screen web app cannot be opened by that scheme, so the person returns to it and pastes the ticket.

## Invites and the iPhone Home Screen

iPhone gives each Home Screen icon its own storage. An icon never sees Safari's or Chrome's sign-in, and it opens the manifest's start page unless the page has no manifest.

- On an iPhone, `index.html` removes the manifest link from invite addresses, so the icon saves the invite itself.
- The browser shows the Add to Home Screen steps and does not accept a co-owner invite, because that invite opens once. The icon accepts it and keeps its own session.
- Later launches still open the invite address. `src/lib/inviteJoin.ts` remembers the home it opened, so they go straight to that home.
- Someone who already joined in the browser gets a new one-time co-owner invite for the same account, made with `invite_co_owner`.
- A provider signs in from the icon by email. The email link opens the browser, so they paste its restore ticket in the icon.

Android shares the browser's sign-in with the installed app, so its invites are accepted in the browser.

## Restore email templates

A template change is optional. The handoff above works with the templates as they are sent today. If Alex later wants the email itself to show a code, the templates can include `{{ .Token }}`.

Reset password:

```html
<h2>Reset your password</h2>
<p>We received a request to restore your Homebook account.</p>
<p>Open the Homebook app and enter this code:</p>
<p>{{ .Token }}</p>
<p>Or use this link. The link signs in the browser that opens it, not the home-screen app:</p>
<p><a href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=recovery">Reset password</a></p>
```

Magic link:

```html
<h2>Sign in to Homebook</h2>
<p>Open the Homebook app and enter this code:</p>
<p>{{ .Token }}</p>
<p>Or use this link. The link signs in the browser that opens it, not the home-screen app:</p>
<p><a href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=email">Sign in</a></p>
```

`{{ .RedirectTo }}` for a password reset already includes `?next=reset`. Confirm that `https://4lex-4shaw.github.io/homebook-prototype/` stays on the redirect allow list. The GitHub Pages root `https://4lex-4shaw.github.io/` is not the app.
