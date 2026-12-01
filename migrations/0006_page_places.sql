-- A note can show several places on one page ("India + Pakistan"). place_id stays the first
-- (main) place; places lists every place on the page, so searching any of them finds the note.
-- Runs as the owner role, after 0004. Safe to run again.
alter table public.pages add column if not exists places text[] not null default '{}';
