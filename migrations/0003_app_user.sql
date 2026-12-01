-- The Worker connects as app_user, which can only touch the rows it needs.
-- Runs as the owner role, after 0001 and 0002.
--
-- With `npm run db:migrate`, the script creates app_user from APP_USER_PASSWORD in .env first.
-- In the Neon SQL Editor instead, create the role once yourself. Pick a long random password and
-- keep it only in .env and the Hyperdrive config, never in code:
--
--   create role app_user with login password 'REPLACE_WITH_LONG_RANDOM_PASSWORD';
--
-- Then run the grants below.

-- Whatever the database is called (Neon's default is neondb).
do $$ begin
  execute format('grant connect on database %I to app_user', current_database());
end $$;
grant usage on schema public to app_user;

grant select, insert, update, delete on public.pages to app_user;
grant select, insert, update, delete on
  public."user", public."session", public."account", public."verification", public."rateLimit"
  to app_user;
