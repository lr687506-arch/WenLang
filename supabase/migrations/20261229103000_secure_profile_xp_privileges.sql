begin;

-- XP is server-managed. The client may edit profile metadata, never the score.
revoke update on table public.profiles from public, anon, authenticated;
grant update (
  username,
  full_name,
  avatar_url,
  native_language,
  target_languages,
  onboarding_completed,
  interface_language
) on table public.profiles to authenticated;

-- New profile provisioning remains possible, but the client cannot choose XP.
revoke insert on table public.profiles from public, anon, authenticated;
grant insert (
  id,
  username,
  full_name,
  avatar_url,
  native_language,
  target_languages,
  onboarding_completed,
  interface_language
) on table public.profiles to authenticated;

drop policy if exists "Usuário atualiza próprio perfil" on public.profiles;
create policy "Usuário atualiza próprio perfil"
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Keep the existing SECURITY DEFINER implementation for trusted server-side
-- callers only. A fixed empty search_path prevents object-shadowing attacks.
create or replace function public.increment_user_xp(user_uuid uuid, xp_amount integer)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if user_uuid is null or xp_amount is null or xp_amount < 1 or xp_amount > 1000 then
    raise exception 'Invalid XP award request' using errcode = '22023';
  end if;

  update public.profiles
  set xp_points = coalesce(xp_points, 0) + xp_amount
  where id = user_uuid;

  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;
end;
$function$;

revoke all on function public.increment_user_xp(uuid, integer) from public, anon, authenticated;
grant execute on function public.increment_user_xp(uuid, integer) to service_role;

commit;
