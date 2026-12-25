create extension if not exists pgcrypto with schema extensions;

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null unique,
  admin_hash text not null,
  locked boolean not null default false,
  room_key text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  created_at timestamptz not null default now()
);

create table public.members (
  token uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  nick text not null,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
create index members_class_idx on public.members(class_id);

create table public.docs (
  class_id uuid not null references public.classes(id) on delete cascade,
  path text not null,
  parent text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (class_id, path)
);
create index docs_parent_idx on public.docs(class_id, parent);

alter table public.classes enable row level security;
alter table public.members enable row level security;
alter table public.docs enable row level security;
-- no policies: the browser reaches these tables only through the functions below

create or replace function public._member(p_token uuid)
returns public.members language sql stable security definer set search_path = public as $$
  select * from public.members where token = p_token
$$;

create or replace function public.join_class(p_code text, p_nick text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare c public.classes; m public.members; n text := left(btrim(coalesce(p_nick, '')), 24);
begin
  if n = '' then raise exception 'nick_required'; end if;
  select * into c from public.classes where code = upper(btrim(p_code));
  if not found then raise exception 'bad_code'; end if;
  insert into public.members(class_id, nick) values (c.id, n) returning * into m;
  return jsonb_build_object('token', m.token, 'class', c.name, 'locked', c.locked, 'room', c.room_key, 'nick', m.nick);
end $$;

create or replace function public.class_info(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m public.members; c public.classes;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  update public.members set last_seen = now() where token = p_token;
  select * into c from public.classes where id = m.class_id;
  return jsonb_build_object('class', c.name, 'locked', c.locked, 'room', c.room_key, 'nick', m.nick);
end $$;

create or replace function public.doc_get(p_token uuid, p_path text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m public.members; d jsonb;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  select data into d from public.docs where class_id = m.class_id and path = p_path;
  return d;
end $$;

create or replace function public.doc_list(p_token uuid, p_parent text, p_order text default null, p_desc boolean default false, p_limit int default 1000)
returns table(path text, data jsonb) language plpgsql security definer set search_path = public as $$
declare m public.members;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  return query
    select d.path, d.data from public.docs d
    where d.class_id = m.class_id and d.parent = p_parent
    order by
      case when p_order is not null and not p_desc then d.data -> p_order end asc,
      case when p_order is not null and p_desc then d.data -> p_order end desc,
      d.path
    limit least(greatest(coalesce(p_limit, 1000), 1), 2000);
end $$;

create or replace function public.doc_set(p_token uuid, p_path text, p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare m public.members; c public.classes; par text;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  select * into c from public.classes where id = m.class_id;
  if c.locked then raise exception 'locked'; end if;
  if octet_length(p_data::text) > 262144 then raise exception 'too_large'; end if;
  if p_path !~ '^[A-Za-z0-9_.~:@+-]+(/[A-Za-z0-9_.~:@+-]+)*$' then raise exception 'bad_path'; end if;
  par := regexp_replace(p_path, '/[^/]+$', '');
  if par = p_path then raise exception 'bad_path'; end if;
  insert into public.docs(class_id, path, parent, data, updated_at)
  values (m.class_id, p_path, par, p_data, now())
  on conflict (class_id, path) do update set data = excluded.data, updated_at = now();
end $$;

create or replace function public.doc_delete(p_token uuid, p_path text)
returns void language plpgsql security definer set search_path = public as $$
declare m public.members; c public.classes;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  select * into c from public.classes where id = m.class_id;
  if c.locked then raise exception 'locked'; end if;
  delete from public.docs where class_id = m.class_id and path = p_path;
end $$;

-- teacher controls: the admin password is checked here, never stored in the page
create or replace function public.admin_status(p_code text, p_password text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare c public.classes;
begin
  select * into c from public.classes where code = upper(btrim(p_code));
  if not found or c.admin_hash <> crypt(p_password, c.admin_hash) then raise exception 'bad_admin'; end if;
  return jsonb_build_object('class', c.name, 'locked', c.locked, 'room', c.room_key,
    'members', (select count(*) from public.members where class_id = c.id),
    'active', (select count(*) from public.members where class_id = c.id and last_seen > now() - interval '10 minutes'),
    'docs', (select count(*) from public.docs where class_id = c.id));
end $$;

create or replace function public.admin_set_lock(p_code text, p_password text, p_locked boolean)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare c public.classes;
begin
  select * into c from public.classes where code = upper(btrim(p_code));
  if not found or c.admin_hash <> crypt(p_password, c.admin_hash) then raise exception 'bad_admin'; end if;
  update public.classes set locked = p_locked where id = c.id;
  return public.admin_status(p_code, p_password);
end $$;

create or replace function public.admin_set_code(p_code text, p_password text, p_new_code text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare c public.classes; nc text := upper(btrim(p_new_code));
begin
  select * into c from public.classes where code = upper(btrim(p_code));
  if not found or c.admin_hash <> crypt(p_password, c.admin_hash) then raise exception 'bad_admin'; end if;
  if nc !~ '^[A-Z0-9-]{4,24}$' then raise exception 'bad_code_format'; end if;
  update public.classes set code = nc where id = c.id;
  return jsonb_build_object('code', nc);
end $$;

-- sign everyone out (new code alone keeps joined people in; this removes them)
create or replace function public.admin_kick_all(p_code text, p_password text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare c public.classes;
begin
  select * into c from public.classes where code = upper(btrim(p_code));
  if not found or c.admin_hash <> crypt(p_password, c.admin_hash) then raise exception 'bad_admin'; end if;
  delete from public.members where class_id = c.id;
  update public.classes set room_key = encode(extensions.gen_random_bytes(16), 'hex') where id = c.id;
  return public.admin_status(p_code, p_password);
end $$;

revoke all on function public._member(uuid) from public, anon, authenticated;
revoke all on all tables in schema public from anon, authenticated;
grant execute on function public.join_class(text, text), public.class_info(uuid), public.doc_get(uuid, text),
  public.doc_list(uuid, text, text, boolean, int), public.doc_set(uuid, text, jsonb), public.doc_delete(uuid, text),
  public.admin_status(text, text), public.admin_set_lock(text, text, boolean), public.admin_set_code(text, text, text),
  public.admin_kick_all(text, text) to anon, authenticated;
