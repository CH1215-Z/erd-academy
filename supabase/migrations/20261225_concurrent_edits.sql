-- Many people editing one ERD at once.
-- 1) doc_set can check the version the writer started from (p_prev). When someone else saved the
--    item first, nothing is written and the item as it is now comes back; the writer merges and
--    tries again. Callers that leave p_prev out write as before.
-- 2) doc_changes answers a page's regular check with only what changed, not the whole list.

create or replace function public._item_rev(d jsonb) returns text
language sql immutable set search_path = public as $$
  select coalesce(nullif(d->>'rev', ''), coalesce(d->>'c', 'undefined') || ':' || coalesce(d->>'at', 'undefined'))
$$;
revoke all on function public._item_rev(jsonb) from public, anon, authenticated;

drop function if exists public.doc_set(uuid, text, jsonb);
create or replace function public.doc_set(p_token uuid, p_path text, p_data jsonb, p_prev text default null) returns jsonb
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
  if p_prev is null then
    insert into public.docs(class_id, path, parent, data, updated_at)
    values (m.class_id, p_path, par, p_data, now())
    on conflict (class_id, path) do update set data = excluded.data, updated_at = now();
    return null;
  end if;
  -- the row lock taken here makes the check and the write one step
  insert into public.docs as d (class_id, path, parent, data, updated_at)
  values (m.class_id, p_path, par, p_data, now())
  on conflict (class_id, path) do update set data = excluded.data, updated_at = clock_timestamp()
    where public._item_rev(d.data) = p_prev;
  if found then return null; end if;
  select data into old from public.docs where class_id = m.class_id and path = p_path;
  return old;
end $$;
revoke all on function public.doc_set(uuid, text, jsonb, text) from public;
grant execute on function public.doc_set(uuid, text, jsonb, text) to anon, authenticated, service_role;

-- rows: written in the last p_age seconds. sig: a fingerprint of which documents exist; the ids
-- come along only when it differs from the one the page saw last. n: how many there are.
create or replace function public.doc_changes(p_token uuid, p_parent text, p_age double precision, p_sig text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.members; s text; k int; since timestamptz := now() - make_interval(secs => least(greatest(coalesce(p_age, 60), 1), 86400));
begin
  select * into m from public.members where token = p_token;
  if not found then raise exception 'not_member'; end if;
  if not public._path_ok(m, p_parent) or public._read_denied(m, p_parent) is not null then return null; end if;
  select md5(coalesce(string_agg(path, ',' order by path), '')), count(*) into s, k
    from public.docs where class_id = m.class_id and parent = p_parent;
  return jsonb_build_object('sig', s, 'n', k,
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('path', path, 'data', data)), '[]'::jsonb)
      from public.docs where class_id = m.class_id and parent = p_parent and updated_at > since))
    || case when s is distinct from p_sig then jsonb_build_object('ids',
      (select coalesce(jsonb_agg(substr(path, length(p_parent) + 2)), '[]'::jsonb)
        from public.docs where class_id = m.class_id and parent = p_parent)) else '{}'::jsonb end;
end $$;
revoke all on function public.doc_changes(uuid, text, double precision, text) from public;
grant execute on function public.doc_changes(uuid, text, double precision, text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
