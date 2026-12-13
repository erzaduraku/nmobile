-- 016_ad_analyses: latest AI Ads Advisor analysis per post (written by the analyze-ad Edge Function).
-- Run once in the Supabase SQL Editor. Safe to run again. Does not touch any existing table.
-- One row per (user, post): re-analysing replaces it, so the table never grows. It also serves as a short cache
-- (the function reuses an analysis younger than a few hours instead of calling the AI again).
-- post_id is text because Instagram-only posts have ids like 'ig:<media id>' (not a posts.id uuid).
-- analysis_result = { visual, caption, reasons, improvements } (the picture/caption judgement only; never statistics).
create table if not exists public.ad_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id text not null,
  analysis_result jsonb not null,
  model_version text not null,
  created_at timestamptz not null default now(),
  unique (user_id, post_id)
);

alter table public.ad_analyses enable row level security;

-- Users may only read their own analyses. Nobody writes from the browser: the Edge Function uses the
-- service role (which bypasses RLS), so results can't be forged.
drop policy if exists "lexo te miat" on public.ad_analyses;
create policy "lexo te miat" on public.ad_analyses for select to authenticated using (auth.uid() = user_id);
