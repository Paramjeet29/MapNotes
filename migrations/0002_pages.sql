-- One row per user per place: the whole page (outline + notes) as an Excalidraw scene.
-- Run in the Neon SQL Editor as the owner role, after 0001_auth.sql.

create table if not exists public.pages (
  user_id      text    not null references public."user"(id) on delete cascade,
  place_id     text    not null,
  name         text    not null,
  type         text    not null check (type in ('country', 'state', 'district')),
  data_version text    not null,
  scene        jsonb   not null,                 -- Excalidraw scene: outline + notes, all vector
  thumb        text,                             -- small JPEG data URL for the My Notes grid
  created_at   bigint  not null,                 -- ms since epoch, from the device
  updated_at   bigint  not null,                 -- ms since epoch, from the device; newest wins
  deleted      boolean not null default false,   -- soft delete, so it reaches other devices
  -- When the server last changed the row. Devices pull by this, not by updated_at,
  -- so a device with a slow clock can't hide its changes from the others.
  server_updated_at timestamptz not null default now(),
  primary key (user_id, place_id)
);

create index if not exists pages_user_server_updated
  on public.pages (user_id, server_updated_at, place_id);
