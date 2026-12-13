-- pgTAP tests for migration 022 (uncertain publishes, server-owned publish columns, OAuth state table).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(12);

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-0000000000a1', 'a22@test.local'),
  ('bbbbbbbb-0000-4000-8000-0000000000b2', 'b22@test.local');

-- server (service role) creates rows in states only an Edge Function can set
set local role service_role;
insert into public.posts (id, user_id, template, type, status, ig_container_id, publish_started_at, schedule_error) values
  ('22000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000a1', 'hero', 'post', 'unknown', 'c-1', now(), 'unsure'),
  ('22000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-0000000000a1', 'hero', 'post', 'unknown', 'c-2', now(), 'unsure');
select is((select count(*)::int from public.posts where status = 'unknown'), 2, 'the server can store unknown rows');

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-4000-8000-0000000000a1","role":"authenticated"}';

select throws_like($$ update public.posts set status = 'scheduled', scheduled_at = now() + interval '1 day' where id = '22000000-0000-4000-8000-000000000001' $$,
  '%unknown -> scheduled is not allowed%', 'an unknown row cannot be rescheduled (it may already be published)');
select throws_like($$ update public.posts set status = 'posted' where id = '22000000-0000-4000-8000-000000000001' $$,
  '%unknown -> posted is not allowed%', 'a user cannot mark an unknown row posted');
select throws_like($$ update public.posts set ig_container_id = null where id = '22000000-0000-4000-8000-000000000001' $$,
  '%server only%', 'ig_container_id is server-owned');
select throws_like($$ update public.posts set publish_started_at = null where id = '22000000-0000-4000-8000-000000000001' $$,
  '%server only%', 'publish_started_at is server-owned');
select throws_like($$ insert into public.posts (user_id, template, type, status, ig_container_id) values (auth.uid(), 'hero', 'post', 'draft', 'c-x') $$,
  '%server only%', 'a new row cannot carry a container id');
select throws_like($$ insert into public.posts (user_id, template, type, status) values (auth.uid(), 'hero', 'post', 'unknown') $$,
  '%cannot have status unknown%', 'a user cannot create an unknown row');
select lives_ok($$ update public.posts set status = 'draft', schedule_error = null where id = '22000000-0000-4000-8000-000000000001' $$,
  'the owner can turn an unknown row back into a draft after checking Instagram');

-- user B cannot touch A's unknown row (RLS: no row matches)
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-4000-8000-0000000000b2","role":"authenticated"}';
update public.posts set status = 'draft' where id = '22000000-0000-4000-8000-000000000002';
reset role;
select is((select status from public.posts where id = '22000000-0000-4000-8000-000000000002'), 'unknown',
  'another user cannot change an unknown row');

-- OAuth state: browser roles have no access at all
set local role service_role;
insert into public.instagram_oauth_states (state_hash, user_id, expires_at)
  values ('h1', 'aaaaaaaa-0000-4000-8000-0000000000a1', now() + interval '10 minutes');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-4000-8000-0000000000a1","role":"authenticated"}';
select throws_like($$ select * from public.instagram_oauth_states $$, '%permission denied%',
  'the owner cannot read OAuth states');
select throws_like($$ insert into public.instagram_oauth_states (state_hash, user_id, expires_at) values ('h2', auth.uid(), now() + interval '1 hour') $$,
  '%permission denied%', 'a user cannot create an OAuth state directly');
reset role;
set local role anon;
select throws_like($$ delete from public.instagram_oauth_states $$, '%permission denied%',
  'anon cannot delete OAuth states');

select * from finish();
rollback;
