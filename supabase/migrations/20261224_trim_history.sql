-- Each ERD keeps its newest 200 change records and 40 snapshots; older ones are removed
-- when a new one is saved. The editor shows at most these many, so nothing visible is lost.
create or replace function public._trim_history() returns trigger
language plpgsql security definer set search_path = public as $$
declare keep int := case when new.parent like '%/snaps' then 40 else 200 end;
begin
  delete from public.docs d
   where d.class_id = new.class_id and d.parent = new.parent
     and d.path not in (
       select x.path from public.docs x
        where x.class_id = new.class_id and x.parent = new.parent
        order by coalesce((x.data->>'at')::numeric, extract(epoch from x.updated_at) * 1000) desc, x.path desc
        limit keep);
  return null;
end $$;
revoke all on function public._trim_history() from public, anon, authenticated;

drop trigger if exists docs_trim_history on public.docs;
create trigger docs_trim_history after insert on public.docs
  for each row when (new.parent ~ '^teams/[^/]+/diagrams/[^/]+/(log|snaps)$')
  execute function public._trim_history();

-- what is already over the limit goes now
delete from public.docs d using (
  select class_id, path, row_number() over (partition by class_id, parent
    order by coalesce((data->>'at')::numeric, extract(epoch from updated_at) * 1000) desc, path desc) rn,
    case when parent like '%/snaps' then 40 else 200 end lim
  from public.docs where parent ~ '^teams/[^/]+/diagrams/[^/]+/(log|snaps)$') o
where d.class_id = o.class_id and d.path = o.path and o.rn > o.lim;
