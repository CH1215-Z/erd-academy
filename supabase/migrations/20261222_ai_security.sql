-- AI connection safety:
-- * every connection address expires (1 to 90 days, 7 by default); an expired one stops working
-- * an address can be read-only: the AI may read and look, but every write is refused
-- * the page shows only the last 4 characters of the address (the rest is never stored)
-- * a short log of what the AI did with the address (tool name and time, last 50)

alter table public.ai_keys add column if not exists expires_at timestamptz;
alter table public.ai_keys add column if not exists read_only boolean not null default false;
alter table public.ai_keys add column if not exists hint text;
-- addresses made before this change: 7 days from now
update public.ai_keys set expires_at = now() + interval '7 days' where expires_at is null;

create table if not exists public.ai_log (
  id bigserial primary key,
  account_id uuid not null references public.accounts(id) on delete cascade,
  tool text not null,
  at timestamptz not null default now()
);
create index if not exists ai_log_account_at on public.ai_log(account_id, at desc);
alter table public.ai_log enable row level security;

create or replace function public.ai_key_info(p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.members; k public.ai_keys; found_key boolean;
begin
  select * into m from public.members where token = p_token;
  if not found or m.account_id is null then raise exception 'not_member'; end if;
  select * into k from public.ai_keys where account_id = m.account_id;
  found_key := found;
  return jsonb_build_object('exists', found_key, 'created', k.created_at, 'used', k.last_used,
    'expires', k.expires_at, 'expired', found_key and k.expires_at < now(), 'read_only', coalesce(k.read_only, false), 'hint', k.hint,
    'log', coalesce((select jsonb_agg(jsonb_build_object('tool', l.tool, 'at', l.at) order by l.at desc)
      from (select * from public.ai_log where account_id = m.account_id order by at desc limit 12) l), '[]'::jsonb));
end $$;

drop function if exists public.ai_key_new(uuid);
create or replace function public.ai_key_new(p_token uuid, p_read_only boolean default false, p_days integer default 7) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare m public.members; k text;
begin
  select * into m from public.members where token = p_token;
  if not found or m.account_id is null then raise exception 'not_member'; end if;
  if coalesce(p_days, 0) not between 1 and 90 then raise exception 'bad_days'; end if;
  k := 'erd_' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.ai_keys(account_id, key_hash, expires_at, read_only, hint)
  values (m.account_id, public._key_hash(k), now() + make_interval(days => p_days), coalesce(p_read_only, false), right(k, 4))
  on conflict (account_id) do update set key_hash = excluded.key_hash, created_at = now(), last_used = null,
    expires_at = excluded.expires_at, read_only = excluded.read_only, hint = excluded.hint;
  delete from public.members where account_id = m.account_id and ai;   -- the old key's session ends too
  return jsonb_build_object('key', k, 'expires', now() + make_interval(days => p_days), 'read_only', coalesce(p_read_only, false));
end $$;

-- the AI's own session for a key; p_tool goes into the log. An expired key ends its session and
-- answers { error: 'key_expired' } (a raised error would undo the clean-up).
drop function if exists public.ai_session(text);
create or replace function public.ai_session(p_key text, p_tool text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k public.ai_keys; a public.accounts; c public.classes; m public.members;
begin
  select * into k from public.ai_keys where key_hash = public._key_hash(p_key);
  if not found then raise exception 'bad_key'; end if;
  if k.expires_at is not null and k.expires_at < now() then
    delete from public.members where account_id = k.account_id and ai;
    return jsonb_build_object('error', 'key_expired', 'expired', k.expires_at);
  end if;
  select * into a from public.accounts where id = k.account_id;
  select * into c from public.classes where id = a.class_id;
  select * into m from public.members where account_id = a.id and ai limit 1;
  if not found then
    insert into public.members(class_id, nick, account_id, ai) values (c.id, a.name, a.id, true) returning * into m;
  end if;
  update public.members set last_seen = now() where token = m.token;
  update public.ai_keys set last_used = now() where account_id = a.id;
  if p_tool is not null and p_tool ~ '^[a-z_]{1,40}$' then
    insert into public.ai_log(account_id, tool) values (a.id, p_tool);
    delete from public.ai_log where account_id = a.id and id not in (select id from public.ai_log where account_id = a.id order by at desc limit 50);
  end if;
  return jsonb_build_object('token', m.token, 'nick', a.name, 'group', a.grp, 'account', a.id,
    'class', c.name, 'locked', c.locked, 'room', c.room_key, 'role', a.role,
    'read_only', k.read_only, 'expires', k.expires_at);
end $$;

-- writes: as before, and nothing at all through a read-only AI address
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
    if comment then return null; end if;
    return 'role_denied';
  end if;
  if p like 'teams/t40%' then return null; end if;
  pre := public._group_prefix(a.grp);
  if p = pre or left(p, length(pre) + 1) = pre || '/' then return null; end if;
  if comment then return null; end if;
  return 'role_denied';
end $$;

revoke all on function public._write_denied(public.members, text) from public, anon, authenticated;
grant execute on function public.ai_key_new(uuid, boolean, integer), public.ai_session(text, text) to anon, authenticated;
