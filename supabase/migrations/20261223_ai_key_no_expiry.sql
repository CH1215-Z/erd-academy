-- Connection addresses no longer expire: they work until the student makes a new one or
-- disconnects. p_days still works when given (1 to 90), but the site no longer sends it.
update public.ai_keys set expires_at = null where expires_at is not null;

create or replace function public.ai_key_new(p_token uuid, p_read_only boolean default false, p_days integer default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare m public.members; k text; exp timestamptz;
begin
  select * into m from public.members where token = p_token;
  if not found or m.account_id is null then raise exception 'not_member'; end if;
  if p_days is not null and p_days not between 1 and 90 then raise exception 'bad_days'; end if;
  exp := case when p_days is null then null else now() + make_interval(days => p_days) end;
  k := 'erd_' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.ai_keys(account_id, key_hash, expires_at, read_only, hint)
  values (m.account_id, public._key_hash(k), exp, coalesce(p_read_only, false), right(k, 4))
  on conflict (account_id) do update set key_hash = excluded.key_hash, created_at = now(), last_used = null,
    expires_at = excluded.expires_at, read_only = excluded.read_only, hint = excluded.hint;
  delete from public.members where account_id = m.account_id and ai;   -- the old key's session ends too
  return jsonb_build_object('key', k, 'expires', exp, 'read_only', coalesce(p_read_only, false));
end $$;
