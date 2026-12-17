-- Role rules, third version: every student sees every group.
-- * leaders and members read every group's ERDs and comment on them; they change and delete only
--   their own group's ERDs (and their My ERD). Copying another group's ERD is not offered on the pages.
-- * reviewers: every group, comments only. visitors: every group, read only.
-- * nobody reads another student's My ERD (_path_ok).

create or replace function public._read_denied(m public.members, p text) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if p like 'teams/t40%' or p not like 'teams/%' then return null; end if;   -- My ERD: _path_ok decides
  if m.account_id is null then return 'role_denied'; end if;
  if not exists (select 1 from public.accounts where id = m.account_id) then return 'role_denied'; end if;
  return null;
end $$;

create or replace function public._write_denied(m public.members, p text) returns text
language plpgsql stable security definer set search_path = public as $$
declare a public.accounts; pre text; comment boolean;
begin
  if m.account_id is null then return 'role_denied'; end if;
  select * into a from public.accounts where id = m.account_id;
  if not found or a.role = 'visitor' then return 'role_denied'; end if;
  -- a comment (and its notification) on a shared ERD
  comment := p not like 'teams/t40%'
    and (p ~ '^teams/[^/]+/diagrams/[^/]+/comments/[^/]+$' or p ~ '^teams/[^/]+/notifs/[^/]+$');
  if a.role = 'reviewer' then
    if comment then return null; end if;
    return 'role_denied';
  end if;
  if p like 'teams/t40%' then return null; end if;           -- My ERD: _path_ok decides
  pre := public._group_prefix(a.grp);
  if p = pre or left(p, length(pre) + 1) = pre || '/' then return null; end if;
  if comment then return null; end if;                        -- comments on other groups
  return 'role_denied';
end $$;

revoke all on function public._read_denied(public.members, text) from public, anon, authenticated;
revoke all on function public._write_denied(public.members, text) from public, anon, authenticated;
