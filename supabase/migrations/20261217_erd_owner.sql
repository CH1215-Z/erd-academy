-- Who made an ERD, and who may delete it.
-- The server stamps the creator's account on the ERD's own document (teams/<team>/diagrams/<id>)
-- when it is first written and keeps it on every later write, so a client cannot change it.
-- A personal ERD (My ERD) is deleted by its owner as before; an ERD in a group or any other
-- shared team only by the student who made it. ERDs made before this have no createdById:
-- for those the creator's name (createdBy) is matched against the student's account name.

create or replace function public._is_erd(p text) returns boolean
language sql immutable set search_path = public as $$
  select p ~ '^teams/[^/]+/diagrams/[^/]+$'
$$;

create or replace function public._erd_creator_ok(m public.members, data jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select m.account_id is not null and (
    data->>'createdById' = m.account_id::text
    or (not (data ? 'createdById') and exists (
      select 1 from public.accounts a where a.id = m.account_id and lower(a.name) = lower(coalesce(data->>'createdBy', '')))))
$$;
revoke all on function public._erd_creator_ok(public.members, jsonb) from public, anon, authenticated;

create or replace function public.doc_set(p_token uuid, p_path text, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare m public.members; c public.classes; par text; old jsonb;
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

-- the ERD's own document is deleted only by whoever may delete the ERD
create or replace function public.doc_delete(p_token uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.members; c public.classes; old jsonb;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  select * into c from public.classes where id = m.class_id;
  if c.locked then raise exception 'locked'; end if;
  if not public._path_ok(m, p_path) then raise exception 'not_owner'; end if;
  if public._is_erd(p_path) and p_path not like 'teams/t40%' then
    select data into old from public.docs where class_id = m.class_id and path = p_path;
    if old is not null and not public._erd_creator_ok(m, old) then raise exception 'not_creator'; end if;
  end if;
  delete from public.docs where class_id = m.class_id and path = p_path;
end $$;

-- deletes one ERD with everything under it (items, snapshots, comments, log)
create or replace function public.erd_delete(p_token uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.members; c public.classes; old jsonb;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  select * into c from public.classes where id = m.class_id;
  if c.locked then raise exception 'locked'; end if;
  if coalesce(p_path, '') !~ '^teams/t[0-9a-f]{1,120}/diagrams/[A-Za-z0-9_.~:@+-]{1,140}$' then raise exception 'bad_path'; end if;
  if not public._path_ok(m, p_path) then raise exception 'not_owner'; end if;
  if p_path not like 'teams/t40%' then
    select data into old from public.docs where class_id = m.class_id and path = p_path;
    if old is null then return; end if;
    if not public._erd_creator_ok(m, old) then raise exception 'not_creator'; end if;
  end if;
  -- an exact prefix, not LIKE: '_' in an id would match any character
  delete from public.docs where class_id = m.class_id and (path = p_path or left(path, length(p_path) + 1) = p_path || '/');
end $$;
grant execute on function public.erd_delete(uuid, text) to anon, authenticated;

-- ERDs made before this: record the creator when the name matches exactly one account
update public.docs d set data = d.data || jsonb_build_object('createdById', a.id::text)
from public.accounts a
where public._is_erd(d.path) and not (d.data ? 'createdById') and a.class_id = d.class_id
  and lower(a.name) = lower(coalesce(d.data->>'createdBy', ''));
