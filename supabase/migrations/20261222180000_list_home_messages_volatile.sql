-- list_home_messages was redefined STABLE in
-- 20261222170000_option_a_helper_provider_co_owner_parity.sql while its body
-- still calls household.hit_limit, which DELETEs and INSERTs into
-- household.limits. PostgREST runs STABLE functions in a read-only
-- transaction, so POST /rest/v1/rpc/list_home_messages fails with HTTP 405
-- (25006: cannot execute DELETE in a read-only transaction).
--
-- Production already applied this ALTER as list_home_messages_volatile,
-- version 20261222134606. This repo file uses 20261222180000 so a fresh
-- apply runs it after the #160 STABLE redefinition. Repo migration
-- timestamps are not the same as production schema_migrations versions
-- (see 20261221220000_my_homes_volatile.sql vs production 20261221220745).
--
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261222170000_option_a_helper_provider_co_owner_parity.sql.

alter function public.list_home_messages(text, uuid) volatile;

comment on function public.list_home_messages(text, uuid) is
  'Lists the caller''s home messages. VOLATILE because household.hit_limit deletes and inserts rate-limit rows. PostgREST would reject that DML inside a STABLE read-only transaction.';
