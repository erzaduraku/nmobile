-- pgTAP tests for migration 020 (posts business rules). Run with: supabase test db
-- Every test runs inside one transaction that is rolled back at the end.
begin;
-- pgTAP (plan, lives_ok, throws_like, ...) is not enabled by default, e.g. in the dashboard SQL Editor
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(25);

-- two users; A owns the rows, B tries to reach them
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a@test.local'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'b@test.local');

-- ---------- as user A (browser) ----------
set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}';

select lives_ok($$ insert into public.posts (id, user_id, template, type, status) values ('10000000-0000-4000-8000-000000000001', auth.uid(), 'hero', 'post', 'draft') $$,
  'a user can create a draft');
select throws_like($$ insert into public.posts (user_id, template, type, status) values (auth.uid(), 'hero', 'post', 'posted') $$,
  '%cannot have status posted%', 'a user cannot create a posted row');
select throws_like($$ insert into public.posts (user_id, template, type, status) values (auth.uid(), 'hero', 'post', 'publishing') $$,
  '%cannot have status publishing%', 'a user cannot create a publishing row');
select throws_like($$ insert into public.posts (user_id, template, type, status, ig_media_id) values (auth.uid(), 'hero', 'post', 'draft', '123') $$,
  '%server only%', 'a user cannot insert an Instagram media id');
select throws_like($$ insert into public.posts (user_id, template, type, status) values (auth.uid(), 'hero', 'post', 'scheduled') $$,
  '%needs scheduled_at%', 'a scheduled row needs a time');

select lives_ok($$ update public.posts set status = 'exported', caption = 'x' where id = '10000000-0000-4000-8000-000000000001' $$,
  'draft -> exported is allowed');
select throws_like($$ update public.posts set ig_stats = '{"likes": 999}' where id = '10000000-0000-4000-8000-000000000001' $$,
  '%server only%', 'a user cannot write Instagram statistics');
select throws_like($$ update public.posts set ig_media_id = '123', ig_permalink = 'https://instagram.com/p/x' where id = '10000000-0000-4000-8000-000000000001' $$,
  '%server only%', 'a user cannot write publishing metadata');
select throws_like($$ update public.posts set ig_deleted_at = now() where id = '10000000-0000-4000-8000-000000000001' $$,
  '%server only%', 'a user cannot write ig_deleted_at');
select throws_like($$ update public.posts set status = 'posted' where id = '10000000-0000-4000-8000-000000000001' $$,
  '%exported -> posted is not allowed%', 'a user cannot mark a row posted');
select throws_like($$ update public.posts set status = 'publishing' where id = '10000000-0000-4000-8000-000000000001' $$,
  '%exported -> publishing is not allowed%', 'a user cannot take the publishing lock');
select throws_like($$ update public.posts set status = 'failed' where id = '10000000-0000-4000-8000-000000000001' $$,
  '%exported -> failed is not allowed%', 'a user cannot mark a row failed');
select lives_ok($$ update public.posts set status = 'scheduled', scheduled_at = now() + interval '1 day' where id = '10000000-0000-4000-8000-000000000001' $$,
  'exported -> scheduled is allowed');
select throws_like($$ update public.posts set schedule_error = 'fake' where id = '10000000-0000-4000-8000-000000000001' $$,
  '%server only%', 'a user cannot write a schedule error');
select lives_ok($$ update public.posts set status = 'draft', scheduled_at = null, schedule_error = null where id = '10000000-0000-4000-8000-000000000001' $$,
  'scheduled -> draft (cancel) is allowed');

-- ---------- as the Edge Functions (service role) ----------
reset role;
set local role service_role;
select lives_ok($$ update public.posts set status = 'publishing' where id = '10000000-0000-4000-8000-000000000001' $$,
  'the server can lock a row for publishing');

reset role;
set local role authenticated;
select throws_like($$ update public.posts set caption = 'changed' where id = '10000000-0000-4000-8000-000000000001' $$,
  '%publishing post cannot be changed%', 'a user cannot change a row while it is published');
select throws_like($$ delete from public.posts where id = '10000000-0000-4000-8000-000000000001' $$,
  '%being published%', 'a user cannot delete a row while it is published');

reset role;
set local role service_role;
select lives_ok($$ update public.posts set status = 'posted', ig_media_id = '1789', ig_permalink = 'https://www.instagram.com/p/abc/' where id = '10000000-0000-4000-8000-000000000001' $$,
  'the server can store the publish result');

reset role;
set local role authenticated;
select throws_like($$ update public.posts set status = 'draft' where id = '10000000-0000-4000-8000-000000000001' $$,
  '%posted post cannot be changed%', 'a posted row is final');
select lives_ok($$ delete from public.posts where id = '10000000-0000-4000-8000-000000000001' $$,
  'a user can delete a posted row from the app history');

-- ---------- limits: one rule for the app, the scheduler and the trigger ----------
insert into public.posts (id, user_id, template, type, status, created_at)
select ('20000000-0000-4000-8000-00000000000' || i)::uuid, auth.uid(), 'hero', 'post', 'draft', now() - (i || ' hours')::interval
from generate_series(1, 6) i;
-- rows are inserted newest first; when the 6th (oldest timestamp) arrives the trigger keeps it,
-- because the row being saved is never pruned, and removes the oldest of the others (…05)
select is((select count(*)::int from public.posts where status = 'draft'), 5,
  'the draft trigger keeps at most 5 drafts');
select ok(not exists (select 1 from public.posts where id = '20000000-0000-4000-8000-000000000005'),
  'the draft trigger removed the oldest earlier draft, not the row being saved');
select results_eq($$ select id from public.posts_over_limit('draft', gen_random_uuid()) $$,
  $$ values ('20000000-0000-4000-8000-000000000006'::uuid) $$,
  'posts_over_limit returns the oldest draft to make room for a new one');

-- ---------- user B ----------
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}';
select is_empty($$ select id from public.posts_over_limit('draft', null, 'aaaaaaaa-0000-4000-8000-000000000001') $$,
  'another user cannot list someone else''s rows through posts_over_limit');

select * from finish();
rollback;
