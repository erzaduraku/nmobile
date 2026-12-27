-- 017_scheduler_url: the instagram-scheduler cron job reads the project address from Vault instead of having it in the SQL.
-- Run in the Supabase SQL Editor (after 015). Safe to run more than once (idempotent). Does not modify 001-016.
--
-- BEFORE running it, create the secret "project_url" once (SQL Editor). Example address, use your own project's
-- (Project Settings -> API -> Project URL, without a path):
--
--   select vault.create_secret('https://abcdefghijklmnop.supabase.co', 'project_url', 'Supabase project URL for the scheduler');
--
-- To correct it later:
--
--   select vault.update_secret((select id from vault.secrets where name = 'project_url'), 'https://abcdefghijklmnop.supabase.co');
--
-- Without the secret this file stops with an error and changes nothing: the job made by 015 keeps running.
-- Running 015 again brings back the job with the fixed address; run this file again after it.

-- One block, so that the check and the cron change can never be run separately.
do $do$
begin
  -- 1) Stop here, before touching cron, if the address is missing or empty.
  if not exists (
    select 1 from vault.decrypted_secrets where name = 'project_url' and btrim(decrypted_secret) <> ''
  ) then
    raise exception 'Vault secret "project_url" is missing or empty. Create it first (see the top of 017_scheduler_url.sql). The scheduler was not changed.';
  end if;

  -- 2) Same job as in 015 (schedule, headers, body, timeout); only url is different.
  --    Like the scheduler secret, the address is read from Vault each time the job runs.
  perform cron.unschedule(jobid) from cron.job where jobname = 'instagram-scheduler';
  perform cron.schedule('instagram-scheduler', '*/5 * * * *', $job$
  select net.http_post(
    url := (select rtrim(btrim(decrypted_secret), '/') from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/instagram-scheduler',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-scheduler-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'instagram_scheduler_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000)
$job$);
end
$do$;
