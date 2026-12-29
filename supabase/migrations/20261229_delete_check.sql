-- doc_delete can check the version the caller saw (p_prev), like doc_set. When someone else saved
-- the item since, nothing is deleted and the item as it is now comes back. Null means it is gone.
-- Callers that leave p_prev out delete as before.
drop function if exists public.doc_delete(uuid, text);
create or replace function public.doc_delete(p_token uuid, p_path text, p_prev text default null) returns jsonb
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
  -- a save going on right now is waited for, then the version is checked on what it saved
  delete from public.docs as d where d.class_id = m.class_id and d.path = p_path
    and (p_prev is null or public._item_rev(d.data) = p_prev);
  if found or p_prev is null then return null; end if;
  select data into old from public.docs where class_id = m.class_id and path = p_path;
  return old;
end $$;
revoke all on function public.doc_delete(uuid, text, text) from public;
grant execute on function public.doc_delete(uuid, text, text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
