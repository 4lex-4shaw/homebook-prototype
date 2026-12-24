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

Homebook can be added to the iPhone home screen, and it also has Capacitor projects. A restore or sign-in email opens in the phone browser. That browser does not share storage with the home-screen app, so a session created by tapping the link stays in the browser.

The app now asks for the 6-digit code from the same email and verifies it with `verifyOtp`. That creates the session inside the app. If the link is opened in the phone browser anyway, the reset screen tells the person to open the home-screen app and sign in with the new password.

The live email templates still need a dashboard change before the code is visible. Do not apply this from the app. After custom SMTP is on, Alex can paste these templates.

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
