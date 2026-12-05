-- Browsers never talk to the database directly: every read and write goes
-- through the Next.js server, which connects as the table owner.
-- So the public Supabase roles (anon = public key, authenticated = signed-in
-- browser sessions) get no access to anything in the public schema, even if
-- the public key leaks.

-- 1. Turn on row level security for every existing table. With no policies,
--    RLS denies every row to anon/authenticated. The owner role bypasses RLS.
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

-- 2. Remove the grants Supabase gives these roles by default.
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated;

-- 3. Tables, sequences and functions created by later migrations start with
--    no grants for these roles either.
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
