-- Teachers sign in to the admin screen with an admin ID (or, as before, the class code) and the
-- admin password. Five wrong passwords in a row lock the admin screen for 10 minutes.
-- The ID and password themselves are set in the SQL Editor, never in this repository:
--   update public.classes set admin_user = '아이디', admin_hash = crypt('비밀번호', gen_salt('bf'));

alter table public.classes add column if not exists admin_user text;
alter table public.classes add column if not exists admin_fails int not null default 0;
alter table public.classes add column if not exists admin_locked_until timestamptz;
create unique index if not exists classes_admin_user on public.classes (lower(admin_user));

-- The class for these credentials, or an error code. It returns rather than raising so that a
-- wrong password is counted (an exception would roll the count back).
create or replace function public._admin(p_login text, p_password text, out c public.classes, out err text)
language plpgsql security definer set search_path = public, extensions as $$
begin
  select * into c from public.classes
   where lower(admin_user) = lower(btrim(p_login)) or code = upper(btrim(p_login))
   order by (lower(admin_user) = lower(btrim(p_login))) desc nulls last limit 1;
  if not found then c := null; err := 'bad_admin'; return; end if;
  if c.admin_locked_until is not null and c.admin_locked_until > now() then c := null; err := 'admin_locked'; return; end if;
  if c.admin_hash <> crypt(coalesce(p_password, ''), c.admin_hash) then
    if c.admin_fails + 1 >= 5 then
      update public.classes set admin_fails = 0, admin_locked_until = now() + interval '10 minutes' where id = c.id;
    else
      update public.classes set admin_fails = c.admin_fails + 1 where id = c.id;
    end if;
    c := null; err := 'bad_admin'; return;
  end if;
  if c.admin_fails <> 0 or c.admin_locked_until is not null then
    update public.classes set admin_fails = 0, admin_locked_until = null where id = c.id;
  end if;
end $$;
revoke all on function public._admin(text, text) from public, anon, authenticated;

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
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'group', grp, 'last', last_login, 'reset', pin_hash is null) order by grp, name)
      from public.accounts where class_id = c.id), '[]'::jsonb));
end $$;

create or replace function public.admin_set_lock(p_code text, p_password text, p_locked boolean) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare a record;
begin
  select * into a from public._admin(p_code, p_password);
  if a.err is not null then return jsonb_build_object('error', a.err); end if;
  update public.classes set locked = p_locked where id = (a.c).id;
  return public.admin_status(p_code, p_password);
end $$;

create or replace function public.admin_set_code(p_code text, p_password text, p_new_code text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare a record; nc text := upper(btrim(p_new_code));
begin
  select * into a from public._admin(p_code, p_password);
  if a.err is not null then return jsonb_build_object('error', a.err); end if;
  if nc !~ '^[A-Z0-9-]{4,24}$' then return jsonb_build_object('error', 'bad_code_format'); end if;
  update public.classes set code = nc where id = (a.c).id;
  return jsonb_build_object('code', nc, 'admin', (a.c).admin_user);
end $$;

create or replace function public.admin_set_groups(p_code text, p_password text, p_groups int) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare a record;
begin
  select * into a from public._admin(p_code, p_password);
  if a.err is not null then return jsonb_build_object('error', a.err); end if;
  if p_groups is null or p_groups < 1 or p_groups > 30 then return jsonb_build_object('error', 'bad_group'); end if;
  update public.classes set groups = p_groups where id = (a.c).id;
  return public.admin_status(p_code, p_password);
end $$;

create or replace function public.admin_reset_pin(p_code text, p_password text, p_name text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare a record;
begin
  select * into a from public._admin(p_code, p_password);
  if a.err is not null then return jsonb_build_object('error', a.err); end if;
  update public.accounts set pin_hash = null, fails = 0, locked_until = null where class_id = (a.c).id and lower(name) = lower(btrim(p_name));
  return public.admin_status(p_code, p_password);
end $$;

create or replace function public.admin_kick_all(p_code text, p_password text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare a record;
begin
  select * into a from public._admin(p_code, p_password);
  if a.err is not null then return jsonb_build_object('error', a.err); end if;
  delete from public.members where class_id = (a.c).id;
  delete from public.ai_keys where account_id in (select id from public.accounts where class_id = (a.c).id);
  update public.classes set room_key = encode(extensions.gen_random_bytes(16), 'hex') where id = (a.c).id;
  return public.admin_status(p_code, p_password);
end $$;
