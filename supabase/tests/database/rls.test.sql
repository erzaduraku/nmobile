-- pgTAP tests for Row Level Security: user A's data is invisible and unchangeable for user B,
-- server-only tables are closed to browsers, and the Instagram token cannot be read by anyone in the browser.
-- Run with: supabase test db. Everything is rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(28);

insert into auth.users (id, email) values
  ('aaaaaaaa-1111-4000-8000-000000000001', 'rls-a@test.local'),
  ('bbbbbbbb-1111-4000-8000-000000000002', 'rls-b@test.local');

-- data owned by A, created as the server (postgres) would
insert into public.shop_settings (user_id, phone) values ('aaaaaaaa-1111-4000-8000-000000000001', '+383 44 000 000');
insert into public.posts (id, user_id, template, type, status, caption, image_path)
values ('30000000-0000-4000-8000-000000000001', 'aaaaaaaa-1111-4000-8000-000000000001', 'hero', 'post', 'draft', 'A only',
        'aaaaaaaa-1111-4000-8000-000000000001/a.jpg');
insert into public.instagram_accounts (user_id, ig_user_id, username, access_token)
values ('aaaaaaaa-1111-4000-8000-000000000001', '1784', 'shop_a', 'secret-token-a');
insert into public.instagram_media_stats (ig_user_id, media_id, stats) values ('1784', 'm1', '{"likes": 3}');
insert into public.post_image_analyses (id, user_id, post_id, image_hash, provider, model, prompt_version, features)
values ('40000000-0000-4000-8000-000000000001', 'aaaaaaaa-1111-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 'h', 'groq', 'm', '2', '{}');
insert into public.post_image_analysis_links (user_id, analysis_id, post_id)
values ('aaaaaaaa-1111-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001');
insert into public.recommendation_snapshots (user_id, recommendation_type, algorithm_version, dedupe_key)
values ('aaaaaaaa-1111-4000-8000-000000000001', 'template', 'v1', 'k1');
insert into storage.objects (bucket_id, name, owner) values ('posts', 'aaaaaaaa-1111-4000-8000-000000000001/a.jpg', 'aaaaaaaa-1111-4000-8000-000000000001');

-- ---------- user B ----------
set local role authenticated;
set local request.jwt.claims = '{"sub":"bbbbbbbb-1111-4000-8000-000000000002","role":"authenticated"}';

select is_empty($$ select 1 from public.shop_settings where user_id = 'aaaaaaaa-1111-4000-8000-000000000001' $$, 'B cannot read A''s shop settings');
select is_empty($$ select 1 from public.posts $$, 'B cannot read A''s posts');
select is_empty($$ select user_id from public.instagram_accounts $$, 'B cannot read A''s Instagram connection');
select is_empty($$ select 1 from public.post_image_analyses $$, 'B cannot read A''s image analyses');
select is_empty($$ select 1 from public.post_image_analysis_links $$, 'B cannot read A''s analysis links');
select is_empty($$ select 1 from public.recommendation_snapshots $$, 'B cannot read A''s recommendations');
select is_empty($$ select 1 from storage.objects where bucket_id = 'posts' $$, 'B cannot list A''s files');

select is_empty($$ update public.posts set caption = 'hacked' where id = '30000000-0000-4000-8000-000000000001' returning id $$, 'B cannot update A''s post');
select is_empty($$ delete from public.posts where id = '30000000-0000-4000-8000-000000000001' returning id $$, 'B cannot delete A''s post');
select is_empty($$ update public.shop_settings set phone = 'x' where user_id = 'aaaaaaaa-1111-4000-8000-000000000001' returning user_id $$, 'B cannot update A''s settings');
select is_empty($$ delete from public.instagram_accounts where user_id = 'aaaaaaaa-1111-4000-8000-000000000001' returning user_id $$, 'B cannot disconnect A''s Instagram');
select throws_ok($$ insert into public.posts (user_id, template, type, status) values ('aaaaaaaa-1111-4000-8000-000000000001', 'hero', 'post', 'draft') $$,
  '42501', null, 'B cannot create a post owned by A');
select throws_ok($$ insert into public.recommendation_snapshots (user_id, recommendation_type, algorithm_version, dedupe_key) values ('aaaaaaaa-1111-4000-8000-000000000001', 't', 'v1', 'k2') $$,
  '42501', null, 'B cannot add a recommendation for A');
select throws_ok($$ insert into public.posts (user_id, template, type, status, image_path) values (auth.uid(), 'hero', 'post', 'draft', 'aaaaaaaa-1111-4000-8000-000000000001/a.jpg') $$,
  '23514', null, 'B cannot point a post at a file in A''s folder');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner) values ('posts', 'aaaaaaaa-1111-4000-8000-000000000001/evil.jpg', auth.uid()) $$,
  '42501', null, 'B cannot upload into A''s folder');

-- ---------- user A ----------
set local request.jwt.claims = '{"sub":"aaaaaaaa-1111-4000-8000-000000000001","role":"authenticated"}';

select results_eq($$ select caption from public.posts $$, $$ values ('A only') $$, 'A reads A''s own post');
select results_eq($$ select phone from public.shop_settings $$, $$ values ('+383 44 000 000') $$, 'A reads A''s own settings');
select results_eq($$ select username from public.instagram_accounts $$, $$ values ('shop_a') $$, 'A reads the public columns of A''s Instagram connection');
select throws_ok($$ select access_token from public.instagram_accounts $$, '42501', null, 'A cannot read A''s own Instagram token');
select throws_ok($$ select * from public.instagram_accounts $$, '42501', null, 'select * fails because of the hidden token column');
select throws_ok($$ insert into public.instagram_accounts (user_id, ig_user_id, access_token) values (auth.uid(), '1', 't') $$, '42501', null, 'A cannot write an Instagram token');
select throws_ok($$ select * from public.instagram_media_stats $$, '42501', null, 'shared Instagram statistics are server-only');
select throws_ok($$ insert into public.post_image_analyses (user_id, image_hash, provider, model, prompt_version, features) values (auth.uid(), 'x', 'groq', 'm', '2', '{}') $$,
  '42501', null, 'A cannot forge an image analysis');
select throws_ok($$ update public.recommendation_snapshots set score = 1 $$, '42501', null, 'recommendation history cannot be changed');
select results_eq($$ select count(*)::int from storage.objects where bucket_id = 'posts' $$, $$ values (1) $$, 'A sees A''s own file');

-- ---------- anonymous visitor ----------
reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select is_empty($$ select 1 from public.posts $$, 'an anonymous visitor reads no posts');
select is_empty($$ select 1 from public.shop_settings $$, 'an anonymous visitor reads no settings');
select throws_ok($$ select user_id from public.instagram_accounts $$, '42501', null, 'an anonymous visitor cannot query Instagram connections');

select * from finish();
rollback;
