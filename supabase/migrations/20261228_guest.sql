-- Guests (게스트): enter without a name or a password, only to look.
-- A guest is a members row with no account, so _write_denied refuses every write and the calls that
-- need an account (AI key, group roles, My ERD) refuse too. A guest reads every group's ERDs, like a
-- visitor; students' My ERD stays closed (_path_ok).

alter table public.members add column if not exists guest boolean not null default false;

create or replace function public.guest_login() returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.classes; m public.members;
begin
  c := public._current_class();
  if c.id is null then raise exception 'no_class'; end if;
  -- guests leave nothing behind: sessions not used for a day are dropped
  delete from public.members where guest and last_seen < now() - interval '1 day';
  insert into public.members(class_id, nick, guest) values (c.id, '게스트', true) returning * into m;
  return jsonb_build_object('token', m.token, 'class', c.name, 'locked', c.locked, 'room', c.room_key,
    'nick', m.nick, 'group', null, 'groups', c.groups, 'account', null, 'role', 'guest');
end $$;
revoke all on function public.guest_login() from public;
grant execute on function public.guest_login() to anon, authenticated, service_role;

create or replace function public._read_denied(m public.members, p text) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if p like 'teams/t40%' or p not like 'teams/%' then return null; end if;   -- My ERD: _path_ok decides
  if m.guest then return null; end if;
  if m.account_id is null then return 'role_denied'; end if;
  if not exists (select 1 from public.accounts where id = m.account_id) then return 'role_denied'; end if;
  return null;
end $$;

create or replace function public.class_info(p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.members; c public.classes; a public.accounts;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  update public.members set last_seen = now() where token = p_token;
  select * into c from public.classes where id = m.class_id;
  select * into a from public.accounts where id = m.account_id;
  return jsonb_build_object('class', c.name, 'locked', c.locked, 'room', c.room_key, 'nick', m.nick,
    'account', a.id, 'group', a.grp, 'groups', c.groups, 'role', case when m.guest then 'guest' else a.role end);
end $$;

notify pgrst, 'reload schema';
