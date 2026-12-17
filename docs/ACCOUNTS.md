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

The open-ticket count is the unfinished rows in `ticket_status` (anything that is not shipped, disapproved, or discarded). A reviewer sees every ticket. A signed-in person sees only rows whose `submitter_id` is their account, stamped on insert from `auth.uid()`. A signed-out note has a null `submitter_id` and only a reviewer can read it. The count on the Feedback control links to that list.

The recovery key is stored in `household.home_keys` so the same account can open the home on another phone. It is readable only through `my_homes`, which checks `auth.uid()`.
