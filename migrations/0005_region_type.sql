-- Two more page types. Runs as the owner role, after 0002. Safe to run again.
--   region: the World and the continents
--   place:  anything found by online search (a city, a lake, another country's province)
alter table public.pages drop constraint if exists pages_type_check;
alter table public.pages
  add constraint pages_type_check check (type in ('region', 'country', 'state', 'district', 'place'));
