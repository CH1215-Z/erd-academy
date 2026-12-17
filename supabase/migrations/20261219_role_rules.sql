-- Role rules, second version:
-- * leaders and members see only their own group (other groups' ERDs are not listed or read);
--   reviewers and visitors see every group
-- * reviewers and visitors do not write My ERD either (their old ones stay readable)
-- * every leader and member may delete their own group's ERDs
-- * comments on another group: reviewers only (leaders and members comment in their own group)

-- null when the member may read p, otherwise the reason
create or replace function public._read_denied(m public.members, p text) returns text
language plpgsql stable security definer set search_path = public as $$
declare a public.accounts; pre text;
begin
  if p like 'teams/t40%' or p not like 'teams/%' then return null; end if;   -- My ERD: _path_ok decides
  if m.account_id is null then return 'role_denied'; end if;
  select * into a from public.accounts where id = m.account_id;
  if not found then return 'role_denied'; end if;
  if a.role in ('reviewer', 'visitor') then return null; end if;
  pre := public._group_prefix(a.grp);
  if p = pre or left(p, length(pre) + 1) = pre || '/' then return null; end if;
  return 'role_denied';
end $$;

create or replace function public._write_denied(m public.members, p text) returns text
language plpgsql stable security definer set search_path = public as $$
declare a public.accounts; pre text;
begin
  if m.account_id is null then return 'role_denied'; end if;
  select * into a from public.accounts where id = m.account_id;
  if not found or a.role = 'visitor' then return 'role_denied'; end if;
  if a.role = 'reviewer' then
    -- comments (and their notifications) on any group, nothing else
    if p ~ '^teams/[^/]+/diagrams/[^/]+/comments/[^/]+$' or p ~ '^teams/[^/]+/notifs/[^/]+$' then
      if p like 'teams/t40%' then return 'role_denied'; end if;
      return null;
    end if;
    return 'role_denied';
  end if;
  if p like 'teams/t40%' then return null; end if;           -- My ERD: _path_ok decides
  pre := public._group_prefix(a.grp);
  if p = pre or left(p, length(pre) + 1) = pre || '/' then return null; end if;
  return 'role_denied';
end $$;

-- a leader or member deletes any ERD of the own group (and My ERD, checked by _path_ok)
create or replace function public._erd_delete_ok(m public.members, p text, data jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select public._write_denied(m, p) is null
$$;

create or replace function public.doc_get(p_token uuid, p_path text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.members; d jsonb;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  if not public._path_ok(m, p_path) or public._read_denied(m, p_path) is not null then return null; end if;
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
  if not public._path_ok(m, p_parent) or public._read_denied(m, p_parent) is not null then return; end if;
  return query
    select d.path, d.data from public.docs d
    where d.class_id = m.class_id and d.parent = p_parent
    order by
      case when p_order is not null and not p_desc then d.data -> p_order end asc,
      case when p_order is not null and p_desc then d.data -> p_order end desc,
      d.path
    limit least(greatest(coalesce(p_limit, 1000), 1), 2000);
end $$;

-- deleting one's own My ERD: not for reviewers and visitors
create or replace function public.my_erd_delete(p_token uuid, p_id text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.members; c public.classes; p text; why text;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  select * into c from public.classes where id = m.class_id;
  if c.locked then raise exception 'locked'; end if;
  if m.account_id is null or coalesce(p_id, '') !~ '^d[a-z0-9]{4,64}$' then raise exception 'bad_path'; end if;
  p := public._own_prefix(m) || '/diagrams/' || p_id;
  why := public._write_denied(m, p);
  if why is not null then raise exception '%', why; end if;
  delete from public.docs where class_id = m.class_id and (path = p or path like p || '/%');
end $$;

revoke all on function public._read_denied(public.members, text) from public, anon, authenticated;
revoke all on function public._write_denied(public.members, text), public._erd_delete_ok(public.members, text, jsonb) from public, anon, authenticated;

-- deleting a whole ERD follows the same write rule everywhere, My ERD included
create or replace function public.erd_delete(p_token uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.members; c public.classes; why text;
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  select * into c from public.classes where id = m.class_id;
  if c.locked then raise exception 'locked'; end if;
  if coalesce(p_path, '') !~ '^teams/t[0-9a-f]{1,120}/diagrams/[A-Za-z0-9_.~:@+-]{1,140}$' then raise exception 'bad_path'; end if;
  if not public._path_ok(m, p_path) then raise exception 'not_owner'; end if;
  why := public._write_denied(m, p_path);
  if why is not null then raise exception '%', why; end if;
  delete from public.docs where class_id = m.class_id and (path = p_path or left(path, length(p_path) + 1) = p_path || '/');
end $$;
