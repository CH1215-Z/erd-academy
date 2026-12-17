-- Roles: 조장(leader), 조원(member), 검토자(reviewer), 방문자(visitor); the admin (관리자) runs the class.
--
-- * A student keeps the group chosen at the first login; only the admin moves a student.
-- * Every group has one leader: the student who joined it first. When a group has none (its
--   leader moved away, or before this migration), the earliest member who joined takes it.
--   The leader can hand it to another member; the admin can give it to anyone in the group.
-- * Writes to shared ERDs are checked here, so the editor, the home page and AI connections
--   (MCP) all follow the same rules:
--     leader, member  their own group's ERDs; comments (and their notifications) on any group
--     reviewer        comments and notifications only, on any group
--     visitor         nothing shared
--   Everyone keeps their own My ERD (teams/t40…). Reading is as before.
-- * Deleting a group ERD: the student who made it, or the group's leader.
-- * The leader sets the roles of the group's members (member, reviewer, visitor) and can hand
--   over the leadership; the admin sets anyone's group and role.

alter table public.accounts add column if not exists role text not null default 'member';
alter table public.accounts drop constraint if exists accounts_role_check;
alter table public.accounts add constraint accounts_role_check check (role in ('leader', 'member', 'reviewer', 'visitor'));
create unique index if not exists accounts_one_leader on public.accounts(class_id, grp) where role = 'leader';

-- teams/<key of "N조">, the same key the pages make from a team name
create or replace function public._group_prefix(p_grp int) returns text
language sql immutable as $$
  select 'teams/t' || encode(convert_to(p_grp::text || '조', 'UTF8'), 'hex')
$$;

-- gives a leaderless group its earliest member as leader (p_except: never this account)
create or replace function public._fill_leader(p_class uuid, p_grp int, p_except uuid default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext(p_class::text || ':' || p_grp));
  if exists (select 1 from public.accounts where class_id = p_class and grp = p_grp and role = 'leader') then return; end if;
  update public.accounts set role = 'leader'
   where id = (select id from public.accounts
                where class_id = p_class and grp = p_grp and role = 'member' and id is distinct from p_except
                order by created_at, id limit 1);
end $$;

-- null when the member may write p, otherwise the reason
create or replace function public._write_denied(m public.members, p text) returns text
language plpgsql stable security definer set search_path = public as $$
declare a public.accounts; pre text;
begin
  if p like 'teams/t40%' then return null; end if;           -- My ERD: _path_ok decides
  if m.account_id is null then return 'role_denied'; end if;
  select * into a from public.accounts where id = m.account_id;
  if not found or a.role = 'visitor' then return 'role_denied'; end if;
  if p ~ '^teams/[^/]+/diagrams/[^/]+/comments/[^/]+$' or p ~ '^teams/[^/]+/notifs/[^/]+$' then return null; end if;
  if a.role = 'reviewer' then return 'role_denied'; end if;
  pre := public._group_prefix(a.grp);
  if p = pre or left(p, length(pre) + 1) = pre || '/' then return null; end if;
  return 'role_denied';
end $$;

-- may this member delete the ERD (teams/<team>/diagrams/<id>) whose document is data?
create or replace function public._erd_delete_ok(m public.members, p text, data jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select public._write_denied(m, p) is null and (
    public._erd_creator_ok(m, data)
    or exists (select 1 from public.accounts a where a.id = m.account_id and a.role = 'leader'
                 and left(p, length(public._group_prefix(a.grp)) + 1) = public._group_prefix(a.grp) || '/'))
$$;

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
    insert into public.accounts(class_id, name, pin_hash, grp) values (c.id, n, crypt(p_pin, gen_salt('bf')), p_group) returning * into a;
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
  -- the group stays the one chosen first; only the admin moves a student
  update public.accounts set fails = 0, locked_until = null, last_login = now() where id = a.id;
  perform public._fill_leader(c.id, a.grp);
  select * into a from public.accounts where id = a.id;
  insert into public.members(class_id, nick, account_id) values (c.id, a.name, a.id) returning * into m;
  return jsonb_build_object('token', m.token, 'class', c.name, 'locked', c.locked, 'room', c.room_key,
    'nick', a.name, 'group', a.grp, 'groups', c.groups, 'account', a.id, 'created', made, 'role', a.role,
    'moved', (not made and p_group is not null and p_group <> a.grp));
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
    'account', a.id, 'group', a.grp, 'groups', c.groups, 'role', a.role);
end $$;

create or replace function public.ai_session(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k public.ai_keys; a public.accounts; c public.classes; m public.members;
begin
  select * into k from public.ai_keys where key_hash = public._key_hash(p_key);
  if not found then raise exception 'bad_key'; end if;
  select * into a from public.accounts where id = k.account_id;
  select * into c from public.classes where id = a.class_id;
  select * into m from public.members where account_id = a.id and ai limit 1;
  if not found then
    insert into public.members(class_id, nick, account_id, ai) values (c.id, a.name, a.id, true) returning * into m;
  end if;
  update public.members set last_seen = now() where token = m.token;
  update public.ai_keys set last_used = now() where account_id = a.id;
  return jsonb_build_object('token', m.token, 'nick', a.name, 'group', a.grp, 'account', a.id,
    'class', c.name, 'locked', c.locked, 'room', c.room_key, 'role', a.role);
end $$;

create or replace function public.doc_set(p_token uuid, p_path text, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare m public.members; c public.classes; par text; old jsonb; why text;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  select * into c from public.classes where id = m.class_id;
  if c.locked then raise exception 'locked'; end if;
  if octet_length(p_data::text) > 262144 then raise exception 'too_large'; end if;
  if p_path !~ '^[A-Za-z0-9_.~:@+-]+(/[A-Za-z0-9_.~:@+-]+)*$' then raise exception 'bad_path'; end if;
  if not public._path_ok(m, p_path) then raise exception 'not_owner'; end if;
  why := public._write_denied(m, p_path);
  if why is not null then raise exception '%', why; end if;
  par := regexp_replace(p_path, '/[^/]+$', '');
  if par = p_path then raise exception 'bad_path'; end if;
  if public._is_erd(p_path) and jsonb_typeof(p_data) = 'object' then
    select data into old from public.docs where class_id = m.class_id and path = p_path;
    p_data := p_data - 'createdById';
    if old is null then
      if m.account_id is not null then p_data := p_data || jsonb_build_object('createdById', m.account_id::text); end if;
    elsif old ? 'createdById' then
      p_data := p_data || jsonb_build_object('createdById', old->'createdById');
    end if;
  end if;
  insert into public.docs(class_id, path, parent, data, updated_at)
  values (m.class_id, p_path, par, p_data, now())
  on conflict (class_id, path) do update set data = excluded.data, updated_at = now();
end $$;

create or replace function public.doc_delete(p_token uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.members; c public.classes; old jsonb; why text;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  select * into c from public.classes where id = m.class_id;
  if c.locked then raise exception 'locked'; end if;
  if not public._path_ok(m, p_path) then raise exception 'not_owner'; end if;
  why := public._write_denied(m, p_path);
  if why is not null then raise exception '%', why; end if;
  if public._is_erd(p_path) and p_path not like 'teams/t40%' then
    select data into old from public.docs where class_id = m.class_id and path = p_path;
    if old is not null and not public._erd_delete_ok(m, p_path, old) then raise exception 'not_creator'; end if;
  end if;
  delete from public.docs where class_id = m.class_id and path = p_path;
end $$;

create or replace function public.erd_delete(p_token uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.members; c public.classes; old jsonb; why text;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  select * into c from public.classes where id = m.class_id;
  if c.locked then raise exception 'locked'; end if;
  if coalesce(p_path, '') !~ '^teams/t[0-9a-f]{1,120}/diagrams/[A-Za-z0-9_.~:@+-]{1,140}$' then raise exception 'bad_path'; end if;
  if not public._path_ok(m, p_path) then raise exception 'not_owner'; end if;
  if p_path not like 'teams/t40%' then
    why := public._write_denied(m, p_path);
    if why is not null then raise exception '%', why; end if;
    select data into old from public.docs where class_id = m.class_id and path = p_path;
    if old is null then return; end if;
    if not public._erd_delete_ok(m, p_path, old) then raise exception 'not_creator'; end if;
  end if;
  delete from public.docs where class_id = m.class_id and (path = p_path or left(path, length(p_path) + 1) = p_path || '/');
end $$;

-- the student's own group: everyone in it with their role (any student may look)
create or replace function public.group_info(p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.members; a public.accounts;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  select * into a from public.accounts where id = m.account_id;
  if not found then raise exception 'not_member'; end if;
  return jsonb_build_object('group', a.grp, 'role', a.role,
    'members', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'role', x.role, 'me', x.id = a.id, 'last', x.last_login)
        order by (x.role = 'leader') desc, x.created_at)
      from public.accounts x where x.class_id = a.class_id and x.grp = a.grp), '[]'::jsonb));
end $$;

-- the leader sets a group member's role, or hands over the leadership (p_role 'leader')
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
  select * into t from public.accounts where class_id = a.class_id and grp = a.grp and lower(name) = lower(btrim(coalesce(p_name, '')));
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

-- admin: the account list now carries each student's role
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
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'group', grp, 'role', role, 'last', last_login, 'reset', pin_hash is null)
        order by grp, (role = 'leader') desc, name)
      from public.accounts where class_id = c.id), '[]'::jsonb));
end $$;

-- admin: move a student to another group and/or change the role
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
  update public.accounts set grp = p_group, role = p_role where id = t.id;
  -- the group this student left, or led, gets its earliest member as leader
  perform public._fill_leader(c.id, t.grp, t.id);
  if p_role <> 'leader' then perform public._fill_leader(c.id, p_group, t.id); end if;
  return public.admin_status(p_code, p_password);
end $$;

revoke all on function public._group_prefix(int), public._fill_leader(uuid, int, uuid),
  public._write_denied(public.members, text), public._erd_delete_ok(public.members, text, jsonb) from public, anon, authenticated;
grant execute on function public.group_info(uuid), public.group_set_role(uuid, text, text),
  public.admin_set_account(text, text, text, int, text) to anon, authenticated;

-- every group that has students gets its leader: the one who joined first
do $$
declare r record;
begin
  for r in select distinct class_id, grp from public.accounts loop
    perform public._fill_leader(r.class_id, r.grp);
  end loop;
end $$;
