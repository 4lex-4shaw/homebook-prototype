-- my_homes was STABLE while its body calls household.hit_limit, which DELETEs and
-- INSERTs into household.limits. PostgREST runs STABLE functions in a read-only
-- transaction, so POST /rest/v1/rpc/my_homes fails with HTTP 405
-- (25006: cannot execute DELETE in a read-only transaction).
--
-- Every other STABLE function in public and household was checked. None of them
-- call hit_limit or run INSERT, UPDATE, or DELETE inside the function body:
--   public.is_reviewer
--   public.open_magic_invite
--   public.open_vendor_pass
--   public.peek_magic_invite
--   household.key_hash
--   household.client_ip
--   household.recovery_secret
--   household.reveal_recovery_key
--   household.can_read_home_message
--   household.address_is_owned
--   household.owned_home_for_address
--   household.caller_is_owner
--   household.helper_in_visit_window
--   household.caller_is_home_admin
--   household.caller_home_role
--   household.caller_sp_id
-- Those stay STABLE. Every other RPC that calls hit_limit is already VOLATILE.
--
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261221210000_open_magic_invite.sql.

alter function public.my_homes() volatile;

comment on function public.my_homes() is
  'Lists the caller''s homes. VOLATILE because household.hit_limit deletes and inserts rate-limit rows. PostgREST would reject that DML inside a STABLE read-only transaction.';
