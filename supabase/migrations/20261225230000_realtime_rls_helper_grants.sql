-- Realtime apply_rls evaluates published-table policies as the subscriber.
-- Those policies call household.caller_is_home_admin / caller_sp_id /
-- caller_is_home_member. EXECUTE was revoked from PUBLIC and authenticated,
-- so Realtime failed with: permission denied for function caller_is_home_admin.
--
-- Restore EXECUTE for authenticated only. Keep PUBLIC and anon revoked.
-- The helpers stay SECURITY DEFINER and still key off auth.uid().
-- Do not apply this from the coding agent against production.

grant usage on schema household to authenticated;

grant execute on function household.caller_is_home_admin(uuid) to authenticated;
grant execute on function household.caller_is_home_member(uuid) to authenticated;
grant execute on function household.caller_sp_id(uuid) to authenticated;
grant execute on function household.can_read_home_message(uuid, text) to authenticated;

revoke execute on function household.caller_is_home_admin(uuid) from public, anon;
revoke execute on function household.caller_is_home_member(uuid) from public, anon;
revoke execute on function household.caller_sp_id(uuid) from public, anon;
revoke execute on function household.can_read_home_message(uuid, text) from public, anon;

grant select on table household.records to authenticated;
grant select on table household.memberships to authenticated;
grant select on table household.provider_memberships to authenticated;
grant select on table household.homes to authenticated;
grant select on table household.home_messages to authenticated;
grant select on table household.message_reads to authenticated;
grant select on table household.provider_invite_sessions to authenticated;

alter table household.home_messages replica identity full;
