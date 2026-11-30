-- 020_post_rules: the database enforces the posts business rules; the browser is no longer trusted with them.
-- Idempotent. Redefines the limit functions from 013/014 (same behaviour) and adds a guard trigger.
--
-- Who is checked: only the browser roles (authenticated, anon). Edge Functions use service_role and
-- SECURITY DEFINER functions run as their owner, so server code and the limit triggers are not blocked.
--
-- 1) Server-owned columns. Only Edge Functions write them:
--      ig_media_id, ig_permalink, ig_stats, ig_stats_at, ig_deleted_at, schedule_error
--    A browser may only clear schedule_error (set it to null) when it reschedules or cancels.
-- 2) Status changes a browser may make (anything else is rejected):
--      insert:    draft | exported | scheduled
--      draft     -> draft | exported | scheduled
--      exported  -> exported | draft | scheduled
--      scheduled -> scheduled | draft          (reschedule, cancel)
--      failed    -> scheduled | draft          (new time, cancel)
--      publishing, posted: no browser change at all ('publishing' = locked by an Edge Function,
--                          'posted' = final; later edits become a new draft)
--    'publishing', 'posted' and 'failed' are set only by instagram-publish / instagram-scheduler.
-- 3) A scheduled row needs scheduled_at.
-- 4) A row that is being published cannot be deleted from the browser.
-- 5) One definition of the limits (post_limit) and of "which rows are over the limit"
--    (posts_over_limit), used by the app, the scheduler and the safety-net triggers.

-- ---------- limits ----------
create or replace function public.post_limit(p_status text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_status when 'draft' then 5 when 'posted' then 20 end
$$;

-- Rows of one status beyond the limit, oldest first out. p_keep (the row about to be saved) is never
-- returned, and p_room rows are left free for it: the app and the scheduler call this before saving
-- (p_room = 1); the safety-net triggers call it after the rows exist (p_room = 0).
-- Drafts are ordered by created_at, posted rows by updated_at (= when they were posted).
-- SECURITY INVOKER: from the browser RLS limits it to the caller's own rows;
-- p_user is only needed by server code (service role) and by the triggers.
-- Returns the file paths too, so the caller can remove the Storage files before the rows.
drop function if exists public.posts_over_limit(text, uuid, uuid);
create or replace function public.posts_over_limit(p_status text, p_keep uuid default null, p_user uuid default null, p_room integer default 1)
returns table (id uuid, image_path text, photo_path text, photo2_path text, photo_orig_path text)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id, p.image_path, p.photo_path, p.photo2_path, p.photo_orig_path
  from public.posts p
  where public.post_limit(p_status) is not null
    and p.user_id = coalesce(p_user, auth.uid())
    and p.status = p_status
    and (p_keep is null or p.id <> p_keep)
  order by case when p_status = 'draft' then p.created_at else p.updated_at end desc, p.id desc
  offset greatest(coalesce(public.post_limit(p_status), 0) - greatest(coalesce(p_room, 1), 0), 0)
$$;

revoke all on function public.posts_over_limit(text, uuid, uuid, integer) from public, anon;
grant execute on function public.posts_over_limit(text, uuid, uuid, integer) to authenticated, service_role;
grant execute on function public.post_limit(text) to authenticated, service_role;

-- Safety-net triggers from 013/014 now use the same rule. They cannot delete Storage files,
-- so the app and the scheduler remove files and rows first and these normally find nothing.
create or replace function public.enforce_draft_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.posts where id in (select o.id from public.posts_over_limit('draft', null, new.user_id, 0) o);
  return null;
end;
$$;

create or replace function public.enforce_posted_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.posts where id in (select o.id from public.posts_over_limit('posted', null, new.user_id, 0) o);
  return null;
end;
$$;

-- ---------- guard ----------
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
       or new.ig_stats_at is not null or new.ig_deleted_at is not null or new.schedule_error is not null then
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
       or (new.schedule_error is distinct from old.schedule_error and new.schedule_error is not null) then
      raise exception 'Instagram and scheduler fields are set by the server only' using errcode = 'P0001';
    end if;
    if not (
         (old.status = 'draft'     and new.status in ('draft', 'exported', 'scheduled'))
      or (old.status = 'exported'  and new.status in ('exported', 'draft', 'scheduled'))
      or (old.status = 'scheduled' and new.status in ('scheduled', 'draft'))
      or (old.status = 'failed'    and new.status in ('scheduled', 'draft'))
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

drop trigger if exists posts_guard on public.posts;
create trigger posts_guard
before insert or update or delete on public.posts
for each row
execute function public.guard_post_change();
