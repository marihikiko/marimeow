-- Already applied to the live project on 2026-12-24.
-- Only run this again (in the SQL Editor) if you rebuild the database.

-- Visitor counter: the browser can only add 1, never set the number.
create or replace function public.increment_visitors()
returns bigint
language sql
security definer
set search_path = ''
as $$
  update public.visitors set count = count + 1 where id = 1 returning count;
$$;

revoke all on function public.increment_visitors() from public;
grant execute on function public.increment_visitors() to anon, authenticated;
revoke insert, update, delete, truncate on table public.visitors from anon, authenticated;
drop policy if exists "public update visitors" on public.visitors;

-- Guestbook is closed, so block public writes too.
-- When you reopen it you need to grant insert again with a policy that forces is_owner = false.
revoke insert, update, delete, truncate on table public.guestbook from anon, authenticated;
revoke insert, update, delete, truncate on table public.guestbook_reactions from anon, authenticated;
