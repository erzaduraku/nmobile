-- pgTAP: migration 021 keeps the scheduler job, and a browser cannot take the publishing
-- lock or change another user's schedule. The transaction is rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(5);

select ok(
  exists(select 1 from cron.job where jobname = 'instagram-scheduler'),
  'the instagram-scheduler cron job exists');
select ok(
  (select command from cron.job where jobname = 'instagram-scheduler') like '%instagram_scheduler_url%',
  'the cron command reads the function URL from Vault');
select ok(
  (select command from cron.job where jobname = 'instagram-scheduler') like '%zeqkuzsgbbcrwrfmqaqf.supabase.co/functions/v1/instagram-scheduler%',
  'the hosted URL remains the fallback when the Vault URL is empty');

insert into auth.users (id, email) values
  ('cccccccc-1111-4000-8000-000000000001', 'sched-a@test.local'),
  ('dddddddd-1111-4000-8000-000000000002', 'sched-b@test.local');

insert into public.posts (id, user_id, template, type, status, scheduled_at)
values (
  '50000000-0000-4000-8000-000000000001',
  'cccccccc-1111-4000-8000-000000000001',
  'hero', 'post', 'scheduled', now() + interval '1 day');

set local role authenticated;
set local request.jwt.claims = '{"sub":"dddddddd-1111-4000-8000-000000000002","role":"authenticated"}';

select is_empty(
  $$ update public.posts set scheduled_at = now() + interval '2 days' where id = '50000000-0000-4000-8000-000000000001' returning id $$,
  'user B cannot change the schedule of user A''s post');

set local request.jwt.claims = '{"sub":"cccccccc-1111-4000-8000-000000000001","role":"authenticated"}';

select throws_like(
  $$ update public.posts set status = 'publishing' where id = '50000000-0000-4000-8000-000000000001' $$,
  '%not allowed%',
  'the owner cannot take the publishing lock');

select * from finish();
rollback;
