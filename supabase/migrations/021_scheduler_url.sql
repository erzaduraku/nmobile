-- 021_scheduler_url: the cron job reads the function URL from Vault at run time.
-- Migration 015 is already applied and is not edited. It scheduled the job against one hosted project.
-- When Vault secret instagram_scheduler_url is absent, the job keeps that hosted URL, so production
-- behaviour does not change. Local `supabase start` loads supabase/seed.sql, which sets the secret
-- to the local functions URL. The secret value is not stored in this file.

select cron.unschedule(jobid) from cron.job where jobname = 'instagram-scheduler';
select cron.schedule('instagram-scheduler', '*/5 * * * *', $job$
  select net.http_post(
    url := coalesce(
      nullif((select decrypted_secret from vault.decrypted_secrets where name = 'instagram_scheduler_url'), ''),
      'https://zeqkuzsgbbcrwrfmqaqf.supabase.co/functions/v1/instagram-scheduler'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-scheduler-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'instagram_scheduler_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000)
$job$);
