-- A new student joins a group only when its leader (조장) or the admin accepts.
-- accounts.joined: 'ok'   in the group
--                  'wait' asked to join, not answered yet
--                  'no'   turned down by the leader
-- * 'wait' and 'no' look at every group's ERDs and work in My ERD, but write nothing shared.
-- * The first student of a group without a leader is in at once and leads it.
-- * Until accepted, logging in with another group moves the request there; afterwards only the
--   admin moves a student, as before.
-- * Everyone who had an account before this stays in.

alter table public.accounts add column if not exists joined text not null default 'ok';
alter table public.accounts drop constraint if exists accounts_joined_check;
alter table public.accounts add constraint accounts_joined_check check (joined in ('ok', 'wait', 'no'));

-- a group without a leader: its earliest accepted member, otherwise the earliest who asked
create or replace function public._fill_leader(p_class uuid, p_grp int, p_except uuid default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext(p_class::text || ':' || p_grp));
  if exists (select 1 from public.accounts where class_id = p_class and grp = p_grp and role = 'leader') then return; end if;
  update public.accounts set role = 'leader', joined = 'ok'
   where id = (select id from public.accounts
                where class_id = p_class and grp = p_grp and role = 'member' and joined <> 'no' and id is distinct from p_except
                order by (joined = 'ok') desc, created_at, id limit 1);
end $$;

create or replace function public._write_denied(m public.members, p text) returns text
language plpgsql stable security definer set search_path = public as $$
declare a public.accounts; pre text; comment boolean;
begin
  if m.account_id is null then return 'role_denied'; end if;
  if m.ai and exists (select 1 from public.ai_keys k where k.account_id = m.account_id and (k.read_only or k.expires_at < now())) then
    return 'ai_read_only';
  end if;
  select * into a from public.accounts where id = m.account_id;
  if not found or a.role = 'visitor' then return 'role_denied'; end if;
  comment := p not like 'teams/t40%'
    and (p ~ '^teams/[^/]+/diagrams/[^/]+/comments/[^/]+$' or p ~ '^teams/[^/]+/notifs/[^/]+$');
  if a.role = 'reviewer' then
    if comment and a.joined = 'ok' then return null; end if;
    return 'role_denied';
  end if;
  if p like 'teams/t40%' then return null; end if;
  if a.joined <> 'ok' then return 'role_denied'; end if;
  pre := public._group_prefix(a.grp);
  if p = pre or left(p, length(pre) + 1) = pre || '/' then return null; end if;
  if comment then return null; end if;
  return 'role_denied';
end $$;

create or replace function public.login(p_name text, p_pin text, p_group int)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare c public.classes; a public.accounts; m public.members; n text := left(btrim(coalesce(p_name, '')), 24); made boolean := false;
begin
  if n = '' then raise exception 'name_required'; end if;
  if coalesce(p_pin, '') !~ '^[0-9]{4}$' then raise exception 'bad_pin_format'; end if;
  c := public._current_class();
  if c.id is null then raise exception 'no_class'; end if;
  select * into a from public.accounts where class_id = c.id and lower(name) = lower(n) for update;
  if not found then
    if p_group is null or p_group < 1 or p_group > c.groups then raise exception 'bad_group'; end if;
    -- a request; _fill_leader below lets in the first student of a group without a leader
    insert into public.accounts(class_id, name, pin_hash, grp, joined) values (c.id, n, crypt(p_pin, gen_salt('bf')), p_group, 'wait') returning * into a;
    made := true;
  elsif a.locked_until is not null and a.locked_until > now() then
    raise exception 'too_many_tries';
  elsif a.pin_hash is null then
    update public.accounts set pin_hash = crypt(p_pin, gen_salt('bf')), fails = 0, locked_until = null where id = a.id;
  elsif a.pin_hash <> crypt(p_pin, a.pin_hash) then
    if a.fails + 1 >= 5 then
      update public.accounts set fails = 0, locked_until = now() + interval '5 minutes' where id = a.id;
    else
      update public.accounts set fails = a.fails + 1 where id = a.id;
    end if;
    return jsonb_build_object('error', 'bad_pin');   -- returned, not raised, so the failure count is kept
  end if;
  -- the group stays the one chosen first, once accepted; before that another group may be asked
  if a.joined <> 'ok' and p_group is not null and p_group <> a.grp and p_group between 1 and c.groups then
    update public.accounts set grp = p_group, joined = 'wait' where id = a.id;
    a.grp := p_group;
  end if;
  update public.accounts set fails = 0, locked_until = null, last_login = now() where id = a.id;
  perform public._fill_leader(c.id, a.grp);
  select * into a from public.accounts where id = a.id;
  insert into public.members(class_id, nick, account_id) values (c.id, a.name, a.id) returning * into m;
  return jsonb_build_object('token', m.token, 'class', c.name, 'locked', c.locked, 'room', c.room_key,
    'nick', a.name, 'group', a.grp, 'groups', c.groups, 'account', a.id, 'created', made, 'role', a.role, 'joined', a.joined,
    'moved', (not made and p_group is not null and p_group <> a.grp));
end $$;

-- asking: for the leader, how many are waiting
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
    'account', a.id, 'group', a.grp, 'groups', c.groups, 'role', case when m.guest then 'guest' else a.role end, 'joined', a.joined,
    'asking', case when a.role = 'leader' then (select count(*) from public.accounts x where x.class_id = a.class_id and x.grp = a.grp and x.joined = 'wait') else 0 end);
end $$;

create or replace function public.group_info(p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.members; a public.accounts;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  select * into a from public.accounts where id = m.account_id;
  if not found then raise exception 'not_member'; end if;
  return jsonb_build_object('group', a.grp, 'role', a.role, 'joined', a.joined,
    'members', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'role', x.role, 'me', x.id = a.id, 'last', x.last_login)
        order by (x.role = 'leader') desc, x.created_at)
      from public.accounts x where x.class_id = a.class_id and x.grp = a.grp and x.joined = 'ok'), '[]'::jsonb),
    'asking', case when a.role = 'leader' then coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'no', x.joined = 'no') order by (x.joined = 'no'), x.created_at)
      from public.accounts x where x.class_id = a.class_id and x.grp = a.grp and x.joined <> 'ok'), '[]'::jsonb) else '[]'::jsonb end);
end $$;

-- the leader lets a student in (p_ok) or turns the request down
create or replace function public.group_accept(p_token uuid, p_name text, p_ok boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.members; c public.classes; a public.accounts; t public.accounts;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  select * into c from public.classes where id = m.class_id;
  if c.locked then raise exception 'locked'; end if;
  select * into a from public.accounts where id = m.account_id;
  if not found or a.role <> 'leader' or m.ai then raise exception 'not_leader'; end if;
  select * into t from public.accounts where class_id = a.class_id and grp = a.grp and joined <> 'ok'
    and lower(name) = lower(btrim(coalesce(p_name, ''))) for update;
  if not found then raise exception 'not_asking'; end if;
  update public.accounts set joined = case when p_ok then 'ok' else 'no' end where id = t.id;
  return public.group_info(p_token);
end $$;
revoke all on function public.group_accept(uuid, text, boolean) from public;
grant execute on function public.group_accept(uuid, text, boolean) to anon, authenticated, service_role;

create or replace function public.group_set_role(p_token uuid, p_name text, p_role text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.members; c public.classes; a public.accounts; t public.accounts;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  select * into c from public.classes where id = m.class_id;
  if c.locked then raise exception 'locked'; end if;
  select * into a from public.accounts where id = m.account_id;
  if not found or a.role <> 'leader' then raise exception 'not_leader'; end if;
  if p_role not in ('leader', 'member', 'reviewer', 'visitor') then raise exception 'bad_role'; end if;
  select * into t from public.accounts where class_id = a.class_id and grp = a.grp and joined = 'ok' and lower(name) = lower(btrim(coalesce(p_name, '')));
  if not found then raise exception 'not_in_group'; end if;
  if t.id = a.id then raise exception 'bad_role'; end if;
  perform pg_advisory_xact_lock(hashtext(a.class_id::text || ':' || a.grp));
  if p_role = 'leader' then
    update public.accounts set role = 'member' where id = a.id;
    update public.accounts set role = 'leader' where id = t.id;
  else
    update public.accounts set role = p_role where id = t.id;
  end if;
  return public.group_info(p_token);
end $$;

create or replace function public.admin_status(p_code text, p_password text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare a record; c public.classes;
begin
  select * into a from public._admin(p_code, p_password);
  if a.err is not null then return jsonb_build_object('error', a.err); end if;
  c := a.c;
  return jsonb_build_object('class', c.name, 'code', c.code, 'admin', c.admin_user, 'locked', c.locked, 'room', c.room_key, 'groups', c.groups,
    'members', (select count(*) from public.members where class_id = c.id),
    'active', (select count(*) from public.members where class_id = c.id and last_seen > now() - interval '10 minutes'),
    'docs', (select count(*) from public.docs where class_id = c.id),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'group', grp, 'role', role, 'last', last_login, 'reset', pin_hash is null, 'joined', joined)
        order by grp, (role = 'leader') desc, name)
      from public.accounts where class_id = c.id), '[]'::jsonb));
end $$;

-- what the admin saves is settled: the student is in that group
create or replace function public.admin_set_account(p_code text, p_password text, p_name text, p_group int, p_role text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare a record; c public.classes; t public.accounts;
begin
  select * into a from public._admin(p_code, p_password);
  if a.err is not null then return jsonb_build_object('error', a.err); end if;
  c := a.c;
  select * into t from public.accounts where class_id = c.id and lower(name) = lower(btrim(coalesce(p_name, '')));
  if not found then return jsonb_build_object('error', 'no_account'); end if;
  if p_group is null or p_group < 1 or p_group > c.groups then return jsonb_build_object('error', 'bad_group'); end if;
  if p_role is null or p_role not in ('leader', 'member', 'reviewer', 'visitor') then return jsonb_build_object('error', 'bad_role'); end if;
  perform pg_advisory_xact_lock(hashtext(c.id::text || ':' || p_group));
  if p_role = 'leader' then
    update public.accounts set role = 'member' where class_id = c.id and grp = p_group and role = 'leader' and id <> t.id;
  end if;
  update public.accounts set grp = p_group, role = p_role, joined = 'ok' where id = t.id;
  -- the group this student left, or led, gets its earliest member as leader
  perform public._fill_leader(c.id, t.grp, t.id);
  if p_role <> 'leader' then perform public._fill_leader(c.id, p_group, t.id); end if;
  return public.admin_status(p_code, p_password);
end $$;

notify pgrst, 'reload schema';
