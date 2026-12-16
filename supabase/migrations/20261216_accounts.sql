-- Name + 4-digit password accounts, groups (N조) and personal ERDs.
-- Students no longer type a class code: they join the newest class.
-- A personal ERD lives under teams/t40<hex of the account id>/..., the team key of the name
-- '@<account id>'; only that account can read, list, write or delete there.

alter table public.classes add column if not exists groups int not null default 6;
alter table public.classes drop constraint if exists classes_groups_check;
alter table public.classes add constraint classes_groups_check check (groups between 1 and 30);

create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  name text not null,
  pin_hash text,               -- null after a teacher reset: the next login sets a new one
  grp int not null default 1,
  fails int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  last_login timestamptz
);
create unique index if not exists accounts_class_name on public.accounts(class_id, lower(name));
alter table public.accounts enable row level security;

alter table public.members add column if not exists account_id uuid references public.accounts(id) on delete cascade;

create or replace function public._current_class() returns public.classes
language sql stable security definer set search_path = public as $$
  select * from public.classes order by created_at desc limit 1
$$;

create or replace function public._own_prefix(m public.members) returns text
language sql immutable as $$
  select case when m.account_id is null then null
    else 'teams/t' || encode(convert_to('@' || m.account_id::text, 'UTF8'), 'hex') end
$$;

-- personal team paths start with teams/t40 ('@'); only their owner may touch them
create or replace function public._path_ok(m public.members, p text) returns boolean
language sql immutable as $$
  select p not like 'teams/t40%'
    or (public._own_prefix(m) is not null and (p = public._own_prefix(m) or p like public._own_prefix(m) || '/%'))
$$;

create or replace function public.class_public() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.classes;
begin
  c := public._current_class();
  if c.id is null then raise exception 'no_class'; end if;
  return jsonb_build_object('class', c.name, 'groups', c.groups, 'locked', c.locked);
end $$;

create or replace function public.login(p_name text, p_pin text, p_group int)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare c public.classes; a public.accounts; m public.members; n text := left(btrim(coalesce(p_name, '')), 24); made boolean := false;
begin
  if n = '' then raise exception 'name_required'; end if;
  if coalesce(p_pin, '') !~ '^[0-9]{4}$' then raise exception 'bad_pin_format'; end if;
  c := public._current_class();
  if c.id is null then raise exception 'no_class'; end if;
  if p_group is null or p_group < 1 or p_group > c.groups then raise exception 'bad_group'; end if;
  select * into a from public.accounts where class_id = c.id and lower(name) = lower(n) for update;
  if not found then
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
  update public.accounts set fails = 0, locked_until = null, grp = p_group, last_login = now() where id = a.id;
  insert into public.members(class_id, nick, account_id) values (c.id, a.name, a.id) returning * into m;
  return jsonb_build_object('token', m.token, 'class', c.name, 'locked', c.locked, 'room', c.room_key,
    'nick', a.name, 'group', p_group, 'groups', c.groups, 'account', a.id, 'created', made);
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
    'account', a.id, 'group', a.grp, 'groups', c.groups);
end $$;

create or replace function public.doc_get(p_token uuid, p_path text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.members; d jsonb;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  if not public._path_ok(m, p_path) then return null; end if;
  select data into d from public.docs where class_id = m.class_id and path = p_path;
  return d;
end $$;

create or replace function public.doc_list(p_token uuid, p_parent text, p_order text default null, p_desc boolean default false, p_limit integer default 1000)
returns table(path text, data jsonb)
language plpgsql security definer set search_path = public as $$
declare m public.members;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  if not public._path_ok(m, p_parent) then return; end if;
  return query
    select d.path, d.data from public.docs d
    where d.class_id = m.class_id and d.parent = p_parent
    order by
      case when p_order is not null and not p_desc then d.data -> p_order end asc,
      case when p_order is not null and p_desc then d.data -> p_order end desc,
      d.path
    limit least(greatest(coalesce(p_limit, 1000), 1), 2000);
end $$;

create or replace function public.doc_set(p_token uuid, p_path text, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare m public.members; c public.classes; par text;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  select * into c from public.classes where id = m.class_id;
  if c.locked then raise exception 'locked'; end if;
  if octet_length(p_data::text) > 262144 then raise exception 'too_large'; end if;
  if p_path !~ '^[A-Za-z0-9_.~:@+-]+(/[A-Za-z0-9_.~:@+-]+)*$' then raise exception 'bad_path'; end if;
  if not public._path_ok(m, p_path) then raise exception 'not_owner'; end if;
  par := regexp_replace(p_path, '/[^/]+$', '');
  if par = p_path then raise exception 'bad_path'; end if;
  insert into public.docs(class_id, path, parent, data, updated_at)
  values (m.class_id, p_path, par, p_data, now())
  on conflict (class_id, path) do update set data = excluded.data, updated_at = now();
end $$;

create or replace function public.doc_delete(p_token uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.members; c public.classes;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  select * into c from public.classes where id = m.class_id;
  if c.locked then raise exception 'locked'; end if;
  if not public._path_ok(m, p_path) then raise exception 'not_owner'; end if;
  delete from public.docs where class_id = m.class_id and path = p_path;
end $$;

-- deletes one of the member's own personal ERDs with everything under it
create or replace function public.my_erd_delete(p_token uuid, p_id text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.members; c public.classes; p text;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  select * into c from public.classes where id = m.class_id;
  if c.locked then raise exception 'locked'; end if;
  if m.account_id is null or coalesce(p_id, '') !~ '^d[a-z0-9]{4,64}$' then raise exception 'bad_path'; end if;
  p := public._own_prefix(m) || '/diagrams/' || p_id;
  delete from public.docs where class_id = m.class_id and (path = p or path like p || '/%');
end $$;

-- teacher: group count, and the list of student accounts with a password reset
create or replace function public.admin_status(p_code text, p_password text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare c public.classes;
begin
  select * into c from public.classes where code = upper(btrim(p_code));
  if not found or c.admin_hash <> crypt(p_password, c.admin_hash) then raise exception 'bad_admin'; end if;
  return jsonb_build_object('class', c.name, 'locked', c.locked, 'room', c.room_key, 'groups', c.groups,
    'members', (select count(*) from public.members where class_id = c.id),
    'active', (select count(*) from public.members where class_id = c.id and last_seen > now() - interval '10 minutes'),
    'docs', (select count(*) from public.docs where class_id = c.id),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'group', grp, 'last', last_login, 'reset', pin_hash is null) order by grp, name)
      from public.accounts where class_id = c.id), '[]'::jsonb));
end $$;

create or replace function public.admin_set_groups(p_code text, p_password text, p_groups int) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare c public.classes;
begin
  select * into c from public.classes where code = upper(btrim(p_code));
  if not found or c.admin_hash <> crypt(p_password, c.admin_hash) then raise exception 'bad_admin'; end if;
  if p_groups is null or p_groups < 1 or p_groups > 30 then raise exception 'bad_group'; end if;
  update public.classes set groups = p_groups where id = c.id;
  return public.admin_status(p_code, p_password);
end $$;

create or replace function public.admin_reset_pin(p_code text, p_password text, p_name text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare c public.classes;
begin
  select * into c from public.classes where code = upper(btrim(p_code));
  if not found or c.admin_hash <> crypt(p_password, c.admin_hash) then raise exception 'bad_admin'; end if;
  update public.accounts set pin_hash = null, fails = 0, locked_until = null where class_id = c.id and lower(name) = lower(btrim(p_name));
  return public.admin_status(p_code, p_password);
end $$;

revoke all on function public._current_class(), public._own_prefix(public.members), public._path_ok(public.members, text) from public, anon, authenticated;
grant execute on function public.class_public(), public.login(text, text, int), public.my_erd_delete(uuid, text),
  public.admin_set_groups(text, text, int), public.admin_reset_pin(text, text, text) to anon, authenticated;

-- hardening (applied as a second step)
alter function public._own_prefix(public.members) set search_path = public;
alter function public._path_ok(public.members, text) set search_path = public;
-- the class-code entry is gone from the page; students log in with a name and password
revoke execute on function public.join_class(text, text) from public, anon, authenticated;
