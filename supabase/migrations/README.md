# Database migrations

Apply each file once, in order, in the Supabase SQL editor, or let `npx supabase@3.4.0 start` apply all of them to an empty local database.

## Rules

- Never edit a migration that has already been applied, including `../schema.sql` and `015_scheduled_posts.sql`.
- The next change is a new numbered file.
- Prefer idempotent SQL (`if not exists`, `drop policy if exists`, `on conflict do nothing`) and say what each block is for.
- Do not put production service-role keys or the scheduler secret value in a migration. Migration 015 creates the scheduler secret inside Vault at apply time.

## Files

| File                               | Purpose                                                                                                                                                                           |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `001_initial.sql`                  | `shop_settings`, RLS, public `logos` bucket. Same content as `../schema.sql`.                                                                                                     |
| `002_posts.sql`                    | `posts` and the private `posts` bucket.                                                                                                                                           |
| `003_instagram.sql`                | `instagram_accounts`. Browser roles cannot read `access_token`. Public `ig-temp` bucket.                                                                                          |
| `004_drafts.sql`                   | Draft status, `photo_path`, device fields.                                                                                                                                        |
| `005_extra_fields.sql`             | `posts.extra`, WhatsApp and Instagram on shop settings.                                                                                                                           |
| `006_instagram_permalink.sql`      | `ig_media_id` and `ig_permalink`.                                                                                                                                                 |
| `007_post_photos.sql`              | `photo2_path` stored as a file, not a data URL.                                                                                                                                   |
| `008_exported_status.sql`          | `exported` for download or share. Old `posted` rows without an Instagram id become `exported`.                                                                                    |
| `009_photo_original.sql`           | `photo_orig_path` so background removal can be undone.                                                                                                                            |
| `010_instagram_insights.sql`       | Cached `ig_stats` and granted `scopes`.                                                                                                                                           |
| `011_instagram_shared.sql`         | Index on `ig_user_id`. Server-only `instagram_media_stats`.                                                                                                                       |
| `012_ig_deleted.sql`               | `ig_deleted_at` when the media is gone on Instagram. The row and files stay.                                                                                                      |
| `013_draft_limit.sql`              | At most 5 drafts per user.                                                                                                                                                        |
| `014_posted_limit.sql`             | At most 20 posted rows and 20 cached stats.                                                                                                                                       |
| `015_scheduled_posts.sql`          | `scheduled_at`, `schedule_error`, schedule statuses, `pg_cron`, `pg_net`, Vault secret, and a cron job whose URL is the hosted project.                                           |
| `016_post_image_analysis.sql`      | Cached visual features. The service role writes them. The user can read their own rows.                                                                                           |
| `017_post_path_owner.sql`          | A post path is empty or starts with that user's id.                                                                                                                               |
| `018_analysis_links.sql`           | Several posts can link to one analysis without overwriting each other.                                                                                                            |
| `019_recommendation_snapshots.sql` | Recommendation history. Insert and select are limited to the owner.                                                                                                               |
| `020_post_rules.sql`               | Browser roles cannot write Instagram or scheduler columns, cannot make other status changes, and cannot edit `publishing` or `posted` rows. Limits go through `posts_over_limit`. |
| `021_scheduler_url.sql`            | Replaces the cron command so each run reads `instagram_scheduler_url` from Vault. If that secret is empty, the hosted URL from 015 is still used.                                 |

`supabase/seed.sql` sets `instagram_scheduler_url` to the local functions URL. Seed runs on local reset only, not on `supabase db push`.

## Tests

From the repository root, with Docker running and the local stack up:

```bash
npm run test:db
```

That runs pgTAP in `supabase/tests/database/` (`rls.test.sql`, `post_rules.test.sql`, `scheduler.test.sql`). Each file rolls back its transaction.

Deploy `analyze-post-image` after 016 and 018. Set `GROQ_API_KEY` with `supabase secrets set` if analysis should call Groq. That key is not a Vite variable.
