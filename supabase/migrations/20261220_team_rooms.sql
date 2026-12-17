-- Live channels per team. Changes to ERDs (and cursors, drags) travel on one Realtime channel per
-- team (a group "N조", or someone's My ERD) instead of the class-wide one. Its name is an HMAC of
-- the team's key with a class secret the pages never see, handed out only to those who may read
-- the team (_path_ok, _read_denied). The class channel keeps presence only.
-- "Everyone out" (admin_kick_all) makes a new secret, so old channel names stop working.

alter table public.classes add column if not exists team_secret text not null default encode(extensions.gen_random_bytes(16), 'hex');

create or replace function public.team_room(p_token uuid, p_team text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare m public.members; c public.classes; p text;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  if coalesce(p_team, '') !~ '^t[0-9a-f]{2,120}$' then raise exception 'bad_path'; end if;
  p := 'teams/' || p_team;
  if not public._path_ok(m, p) or public._read_denied(m, p) is not null then return null; end if;
  select * into c from public.classes where id = m.class_id;
  return 't' || left(encode(extensions.hmac(p_team, c.team_secret, 'sha256'), 'hex'), 40);
end $$;
grant execute on function public.team_room(uuid, text) to anon, authenticated;

create or replace function public.admin_kick_all(p_code text, p_password text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare a record;
begin
  select * into a from public._admin(p_code, p_password);
  if a.err is not null then return jsonb_build_object('error', a.err); end if;
  delete from public.members where class_id = (a.c).id;
  delete from public.ai_keys where account_id in (select id from public.accounts where class_id = (a.c).id);
  update public.classes set room_key = encode(extensions.gen_random_bytes(16), 'hex'),
    team_secret = encode(extensions.gen_random_bytes(16), 'hex') where id = (a.c).id;
  return public.admin_status(p_code, p_password);
end $$;
