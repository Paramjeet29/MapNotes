-- Several notes per place: each page gets its own id and a title the user picks
-- ("Rajasthan forts", "Rajasthan rivers"). place_id stays, saying which outline it's drawn on.
-- Rows from before keep their place id as their note id, so nothing already synced moves.
-- Runs as the owner role, after 0002. Safe to run again.

alter table public.pages add column if not exists id text;
alter table public.pages add column if not exists title text;
update public.pages set id = place_id where id is null;
update public.pages set title = name where title is null;
alter table public.pages alter column id set not null;
alter table public.pages alter column title set not null;

-- The key becomes (user, note) instead of (user, place).
do $$ begin
  if not exists (
    select 1 from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
     where c.conrelid = 'public.pages'::regclass and c.contype = 'p' and a.attname = 'id'
  ) then
    alter table public.pages drop constraint if exists pages_pkey;
    alter table public.pages add constraint pages_pkey primary key (user_id, id);
  end if;
end $$;

-- Pulls page through a user's rows by server time, with the note id breaking ties.
drop index if exists public.pages_user_server_updated;
create index if not exists pages_user_server_updated_id
  on public.pages (user_id, server_updated_at, id);
