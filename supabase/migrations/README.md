# Database migrations

Run each file once, in order, in the Supabase dashboard: **SQL Editor → New query → paste → Run**.

Files 001-017 are listed below. "(applied)" is what was noted when the file was added; the repository does not track which
migrations a database already has.

## Rules
- Never edit a migration that has already been applied (including `../schema.sql`).
- Every future database change = a **new numbered file** (`018_....sql`, `019_....sql`, ...).
- Write migrations to be idempotent (`if not exists`, `drop policy if exists`, `on conflict do nothing`) and comment what each block does and why.

## Files
- `001_initial.sql` – `shop_settings` table (logo, phone, address per user) + RLS, optional public `logos` bucket. Same SQL as `../schema.sql` (applied).
- `002_posts.sql` – `posts` table (history of generated posts) + RLS, private `posts` storage bucket + per-user policies.
- `003_instagram.sql` – per-user Instagram accounts (token hidden from clients) + `ig-temp` bucket.
- `004_drafts.sql` – drafts (`status` draft/posted, `photo_path`, `updated_at`) and device fields (`model_code`, `region`, `no_active`).
- `005_extra_fields.sql` – `posts.extra` (jsonb with optional fields) and `shop_settings.whatsapp` / `instagram`.
- `006_instagram_permalink.sql` – `posts.ig_media_id` and `posts.ig_permalink` (link to the published Instagram post, for "Hape në Instagram") (applied).
- `007_post_photos.sql` – `posts.photo2_path` (second product photo stored as a file in the `posts` bucket instead of a dataURL in `extra`) (applied).
- `008_exported_status.sql` – new `posts.status` value `exported` (downloaded/shared only); old 'posted' rows without Instagram id/link become 'exported' (applied).
- `009_photo_original.sql` – `posts.photo_orig_path` (original upload kept while the background is removed, for undo) (applied).
- `010_instagram_insights.sql` – `posts.ig_stats` / `ig_stats_at` (cached Instagram statistics) and `instagram_accounts.scopes` (granted permissions) (applied).
- `011_instagram_shared.sql` – index on `instagram_accounts.ig_user_id` (same Instagram account on several app logins is allowed) and `instagram_media_stats` (statistics per Instagram media, server-only) (applied).
- `012_ig_deleted.sql` – `posts.ig_deleted_at` (post deleted directly on Instagram; hidden in the app, row kept) (applied).
- `013_draft_limit.sql` – trigger that keeps the 5 newest drafts per user (safety net; the app removes older drafts and their files first).
- `014_posted_limit.sql` – triggers that keep the 20 newest published posts per user and 20 cached statistics per Instagram account.
- `015_scheduled_posts.sql` – planned posts: `posts.scheduled_at` / `schedule_error`, statuses `scheduled`, `publishing`, `failed`, the scheduler secret in Vault, `check_scheduler_secret`, and the `pg_cron` job `instagram-scheduler` (every 5 minutes, fixed project address).
- `016_ad_analyses.sql` – `ad_analyses` (latest AI Ads Advisor analysis per post, RLS read-own, written only by the `analyze-ad` Edge Function).
- `017_scheduler_url.sql` – same cron job as 015, but the project address is read from the Vault secret `project_url`. **Create the secret first** (the command is at the top of the file); without it the file stops with an error and leaves the current job as it is. If 015 is run again, run 017 again after it.
