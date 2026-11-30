-- 022_publish_reconcile_oauth_state: no blind re-publish after an uncertain result, and server-side OAuth state.
-- Idempotent. Only widens constraints and adds columns/tables; no existing row is rewritten or deleted.
--
-- 1) Status 'unknown': an Edge Function called Instagram's media_publish but could not confirm the result
--    (timeout, network error, or the media id could not be saved). Such a row is never published again
--    automatically. instagram-scheduler reconciles it by asking Instagram for the container's status:
--      PUBLISHED            -> 'posted'  (media id matched from the account's recent media when possible)
--      FINISHED/ERROR/...   -> 'failed'  (Instagram did not publish it; safe to retry)
--      no answer            -> stays 'unknown' and is checked again on the next run
--    A browser may only move 'unknown' -> 'draft' (the user confirmed on Instagram that it is not there).
-- 2) ig_container_id / publish_started_at: written by the Edge Function BEFORE media_publish is called.
--    A row in 'publishing' without ig_container_id never reached media_publish, so failing it is safe.
-- 3) instagram_oauth_states: one-time, expiring OAuth state values bound to the user who started the login.

-- ---------- 1 + 2: posts ----------
alter table public.posts add column if not exists ig_container_id text;
alter table public.posts add column if not exists publish_started_at timestamptz;

alter table public.posts drop constraint if exists posts_status_check;
alter table public.posts add constraint posts_status_check
  check (status in ('draft', 'exported', 'posted', 'scheduled', 'publishing', 'failed', 'unknown'));

-- reconciliation scans 'publishing' / 'unknown' rows by age
create index if not exists posts_status_updated_at_idx on public.posts (status, updated_at)
  where status in ('publishing', 'unknown');

-- Same rules as 020, plus: ig_container_id and publish_started_at are server-owned, and 'unknown'
-- can only become 'draft' from the browser.
create or replace function public.guard_post_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  browser constant boolean := current_user in ('authenticated', 'anon');
begin
  if not browser then
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then
    if old.status = 'publishing' then
      raise exception 'post % is being published and cannot be deleted', old.id using errcode = 'P0001';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.status not in ('draft', 'exported', 'scheduled') then
      raise exception 'a new post cannot have status %', new.status using errcode = 'P0001';
    end if;
    if new.ig_media_id is not null or new.ig_permalink is not null or new.ig_stats is not null
       or new.ig_stats_at is not null or new.ig_deleted_at is not null or new.schedule_error is not null
       or new.ig_container_id is not null or new.publish_started_at is not null then
      raise exception 'Instagram and scheduler fields are set by the server only' using errcode = 'P0001';
    end if;
  else -- UPDATE
    if old.status in ('publishing', 'posted') then
      raise exception 'a % post cannot be changed', old.status using errcode = 'P0001';
    end if;
    if new.user_id is distinct from old.user_id then
      raise exception 'the owner of a post cannot change' using errcode = 'P0001';
    end if;
    if new.ig_media_id is distinct from old.ig_media_id or new.ig_permalink is distinct from old.ig_permalink
       or new.ig_stats is distinct from old.ig_stats or new.ig_stats_at is distinct from old.ig_stats_at
       or new.ig_deleted_at is distinct from old.ig_deleted_at
       or new.ig_container_id is distinct from old.ig_container_id
       or new.publish_started_at is distinct from old.publish_started_at
       or (new.schedule_error is distinct from old.schedule_error and new.schedule_error is not null) then
      raise exception 'Instagram and scheduler fields are set by the server only' using errcode = 'P0001';
    end if;
    if not (
         (old.status = 'draft'     and new.status in ('draft', 'exported', 'scheduled'))
      or (old.status = 'exported'  and new.status in ('exported', 'draft', 'scheduled'))
      or (old.status = 'scheduled' and new.status in ('scheduled', 'draft'))
      or (old.status = 'failed'    and new.status in ('scheduled', 'draft'))
      or (old.status = 'unknown'   and new.status = 'draft')
    ) then
      raise exception 'status change % -> % is not allowed', old.status, new.status using errcode = 'P0001';
    end if;
  end if;

  if new.status = 'scheduled' and new.scheduled_at is null then
    raise exception 'a scheduled post needs scheduled_at' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- ---------- 3: OAuth state ----------
-- Only the SHA-256 of the state is stored. instagram-oauth creates a row on 'start' and deletes it
-- (one-time use) on 'exchange'; the row must belong to the calling user and be unexpired.
create table if not exists public.instagram_oauth_states (
  state_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists instagram_oauth_states_expires_idx on public.instagram_oauth_states (expires_at);
alter table public.instagram_oauth_states enable row level security;
-- no policies and no grants: only the service role (Edge Functions) reads or writes it
revoke all on public.instagram_oauth_states from anon, authenticated;
