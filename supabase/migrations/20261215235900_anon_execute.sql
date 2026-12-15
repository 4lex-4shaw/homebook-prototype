-- Signed-in functions were granted to anon by default privileges.
-- Revoke from public does not remove that explicit grant.
-- Apply after 20261215233906_message_delivery.sql.
-- Anonymous feedback inserts, home backup, and confirmation links stay granted.

revoke execute on function public.thread_gate(uuid, text) from anon;
revoke execute on function public.prepare_provider_invite(uuid, text, text) from anon;
revoke execute on function public.provider_pull(uuid) from anon;
revoke execute on function public.remove_provider(text, text) from anon;
revoke execute on function public.join_confirmed_home(text) from anon;
revoke execute on function public.claim_home(text) from anon;
revoke execute on function public.accept_invites() from anon;
revoke execute on function public.invite_provider(text, text, text) from anon;
revoke execute on function public.invite_provider(text, text) from anon;

notify pgrst, 'reload schema';
