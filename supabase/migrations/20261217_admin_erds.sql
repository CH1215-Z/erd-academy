-- Teacher: the class's shared ERDs (groups and other teams, never a student's My ERD) and
-- deleting one, for example an ERD whose creator is not known or who left the class.
-- Same sign-in as the other admin_* functions: a refusal comes back as { error }.

create or replace function public.admin_erds(p_code text, p_password text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare a record; c public.classes;
begin
  select * into a from public._admin(p_code, p_password);
  if a.err is not null then return jsonb_build_object('error', a.err); end if;
  c := a.c;
  return jsonb_build_object('erds', coalesce((
    select jsonb_agg(jsonb_build_object(
      'path', d.path, 'team', split_part(d.path, '/', 2), 'name', d.data->>'name',
      'createdBy', d.data->>'createdBy', 'known', (d.data ? 'createdById'),
      'updatedBy', d.data->>'updatedBy', 'updatedAt', d.data->'updatedAt', 'tables', d.data->'tables')
      order by split_part(d.path, '/', 2), d.updated_at desc)
    from public.docs d
    where d.class_id = c.id and public._is_erd(d.path) and d.path not like 'teams/t40%'), '[]'::jsonb));
end $$;

create or replace function public.admin_erd_delete(p_code text, p_password text, p_path text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare a record; c public.classes; n int;
begin
  select * into a from public._admin(p_code, p_password);
  if a.err is not null then return jsonb_build_object('error', a.err); end if;
  c := a.c;
  if coalesce(p_path, '') !~ '^teams/t[0-9a-f]{1,120}/diagrams/[A-Za-z0-9_.~:@+-]{1,140}$' or p_path like 'teams/t40%' then
    return jsonb_build_object('error', 'bad_path');
  end if;
  delete from public.docs where class_id = c.id and (path = p_path or left(path, length(p_path) + 1) = p_path || '/');
  get diagnostics n = row_count;
  return jsonb_build_object('deleted', n);
end $$;

grant execute on function public.admin_erds(text, text) to anon, authenticated;
grant execute on function public.admin_erd_delete(text, text, text) to anon, authenticated;
