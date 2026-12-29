-- Admin: deleting a student's account. Its sign-ins and AI address go with it (on delete cascade),
-- and so do its My ERDs, which nobody else can open. The group's ERDs stay.

-- mine: how many My ERDs would go, shown before deleting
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
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'group', x.grp, 'role', x.role, 'last', x.last_login, 'reset', x.pin_hash is null, 'joined', x.joined,
          'mine', (select count(*) from public.docs d where d.class_id = c.id
            and d.parent = 'teams/t' || encode(convert_to('@' || x.id::text, 'UTF8'), 'hex') || '/diagrams'))
        order by x.grp, (x.role = 'leader') desc, x.name)
      from public.accounts x where x.class_id = c.id), '[]'::jsonb));
end $$;

create or replace function public.admin_account_delete(p_code text, p_password text, p_name text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare a record; c public.classes; t public.accounts; pre text;
begin
  select * into a from public._admin(p_code, p_password);
  if a.err is not null then return jsonb_build_object('error', a.err); end if;
  c := a.c;
  select * into t from public.accounts where class_id = c.id and lower(name) = lower(btrim(coalesce(p_name, ''))) for update;
  if not found then return jsonb_build_object('error', 'no_account'); end if;
  pre := 'teams/t' || encode(convert_to('@' || t.id::text, 'UTF8'), 'hex') || '/';
  delete from public.accounts where id = t.id;
  delete from public.docs where class_id = c.id and left(path, length(pre)) = pre;
  -- a group that lost its leader gets the next one
  perform public._fill_leader(c.id, t.grp);
  return public.admin_status(p_code, p_password);
end $$;
revoke all on function public.admin_account_delete(text, text, text) from public;
grant execute on function public.admin_account_delete(text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
