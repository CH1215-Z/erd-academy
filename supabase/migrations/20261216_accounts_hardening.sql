alter function public._own_prefix(public.members) set search_path = public;
alter function public._path_ok(public.members, text) set search_path = public;
-- the class-code entry is gone from the page; students log in with a name and password
revoke execute on function public.join_class(text, text) from public, anon, authenticated;
