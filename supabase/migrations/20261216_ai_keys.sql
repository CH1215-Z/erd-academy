-- Connection keys for AI assistants (Claude, ChatGPT, Gemini …) talking to the erd-mcp function.
-- A student makes one key on the home page; the AI then acts as that student: their own ERDs
-- and their group's. Only a hash of the key is stored. Making a new key cancels the old one.

create table if not exists public.ai_keys (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  key_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used timestamptz
);
alter table public.ai_keys enable row level security;
alter table public.members add column if not exists ai boolean not null default false;

create or replace function public._key_hash(p_key text) returns text
language sql immutable set search_path = public, extensions as $$
  select encode(extensions.digest(coalesce(p_key, ''), 'sha256'), 'hex')
$$;

create or replace function public.ai_key_info(p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.members; k public.ai_keys;
begin
  select * into m from public.members where token = p_token;
  if not found or m.account_id is null then raise exception 'not_member'; end if;
  select * into k from public.ai_keys where account_id = m.account_id;
  return jsonb_build_object('exists', found, 'created', k.created_at, 'used', k.last_used);
end $$;

create or replace function public.ai_key_new(p_token uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare m public.members; k text;
begin
  select * into m from public.members where token = p_token;
  if not found or m.account_id is null then raise exception 'not_member'; end if;
  k := 'erd_' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.ai_keys(account_id, key_hash) values (m.account_id, public._key_hash(k))
  on conflict (account_id) do update set key_hash = excluded.key_hash, created_at = now(), last_used = null;
  delete from public.members where account_id = m.account_id and ai;   -- the old key's session ends too
  return jsonb_build_object('key', k);
end $$;

create or replace function public.ai_key_revoke(p_token uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m public.members;
begin
  select * into m from public.members where token = p_token;
  if not found or m.account_id is null then raise exception 'not_member'; end if;
  delete from public.ai_keys where account_id = m.account_id;
  delete from public.members where account_id = m.account_id and ai;
end $$;

-- the AI's own session for a key: a member row marked ai, reused while the key lives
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
    'class', c.name, 'locked', c.locked, 'room', c.room_key);
end $$;

-- "everyone out" also disconnects the AI keys
create or replace function public.admin_kick_all(p_code text, p_password text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare c public.classes;
begin
  select * into c from public.classes where code = upper(btrim(p_code));
  if not found or c.admin_hash <> crypt(p_password, c.admin_hash) then raise exception 'bad_admin'; end if;
  delete from public.members where class_id = c.id;
  delete from public.ai_keys where account_id in (select id from public.accounts where class_id = c.id);
  update public.classes set room_key = encode(extensions.gen_random_bytes(16), 'hex') where id = c.id;
  return public.admin_status(p_code, p_password);
end $$;

revoke all on function public._key_hash(text) from public, anon, authenticated;
grant execute on function public.ai_key_info(uuid), public.ai_key_new(uuid), public.ai_key_revoke(uuid), public.ai_session(text) to anon, authenticated;
