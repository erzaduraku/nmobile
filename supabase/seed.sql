-- Local seed only. `supabase start` and `supabase db reset` apply this file.
-- `supabase db push` does not. It points pg_cron at the local instagram-scheduler
-- so a fresh local database never calls the hosted project (migration 021).

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'instagram_scheduler_url') then
    perform vault.create_secret(
      'http://127.0.0.1:54321/functions/v1/instagram-scheduler',
      'instagram_scheduler_url',
      'Local edge function URL for the instagram-scheduler cron job');
  end if;
end $$;
