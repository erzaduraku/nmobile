# N Mobile – Database

PostgreSQL (Supabase) with Row Level Security. The schema is defined only by the numbered migrations in
`supabase/migrations/` (001–021). This document describes the result.

## 1. Entity–relationship diagram

```mermaid
erDiagram
  AUTH_USERS ||--o| SHOP_SETTINGS : "has"
  AUTH_USERS ||--o{ POSTS : "owns"
  AUTH_USERS ||--o| INSTAGRAM_ACCOUNTS : "connects"
  AUTH_USERS ||--o{ POST_IMAGE_ANALYSES : "owns"
  AUTH_USERS ||--o{ POST_IMAGE_ANALYSIS_LINKS : "owns"
  AUTH_USERS ||--o{ RECOMMENDATION_SNAPSHOTS : "owns"
  POSTS ||--o{ POST_IMAGE_ANALYSES : "first analysed for"
  POSTS ||--o{ POST_IMAGE_ANALYSIS_LINKS : "linked by"
  POST_IMAGE_ANALYSES ||--o{ POST_IMAGE_ANALYSIS_LINKS : "reused by"
  POSTS ||--o{ RECOMMENDATION_SNAPSHOTS : "refers to"
  INSTAGRAM_ACCOUNTS }o..o{ INSTAGRAM_MEDIA_STATS : "ig_user_id (no FK)"

  AUTH_USERS {
    uuid id PK
    text email
  }
  SHOP_SETTINGS {
    uuid user_id PK,FK
    text phone
    text whatsapp
    text address
    text instagram
    text logo
    timestamptz updated_at
  }
  POSTS {
    uuid id PK
    uuid user_id FK
    text status "draft|exported|scheduled|publishing|posted|failed"
    text template
    text type "post|story"
    text theme
    text model
    text price
    text offer
    text spec
    text info
    text cta
    text model_code
    text region
    boolean no_active
    jsonb extra
    text caption
    text image_path "Storage: user_id/..."
    text photo_path
    text photo2_path
    text photo_orig_path
    timestamptz scheduled_at
    text schedule_error "server only"
    text ig_media_id "server only"
    text ig_permalink "server only"
    jsonb ig_stats "server only"
    timestamptz ig_stats_at "server only"
    timestamptz ig_deleted_at "server only"
    timestamptz created_at
    timestamptz updated_at
  }
  INSTAGRAM_ACCOUNTS {
    uuid user_id PK,FK
    text ig_user_id
    text username
    text access_token "hidden from browser roles"
    timestamptz token_expires_at
    text scopes
    timestamptz updated_at
  }
  INSTAGRAM_MEDIA_STATS {
    text ig_user_id PK
    text media_id PK
    jsonb stats
    timestamptz fetched_at
  }
  POST_IMAGE_ANALYSES {
    uuid id PK
    uuid user_id FK
    uuid post_id FK
    text media_id
    text image_path
    text image_hash
    text provider
    text model
    text prompt_version
    jsonb features
    timestamptz created_at
  }
  POST_IMAGE_ANALYSIS_LINKS {
    uuid id PK
    uuid user_id FK
    uuid analysis_id FK
    uuid post_id FK
    text media_id
    timestamptz created_at
  }
  RECOMMENDATION_SNAPSHOTS {
    uuid id PK
    uuid user_id FK
    uuid post_id FK
    text recommendation_type
    text category
    text format
    text template_id
    text theme_id
    numeric score
    jsonb evidence
    integer sample_size
    numeric confidence
    text algorithm_version
    text dedupe_key
    timestamptz created_at
  }
```

Every `user_id` references `auth.users(id) on delete cascade`, so deleting an account removes all of that
user's data. `instagram_media_stats` is keyed by the Instagram account rather than the app user, because
several app logins may connect the same Instagram account.

## 2. Tables

| Table                       | Purpose                                                   | Browser access (RLS)                                                     | Written by                                                       |
| --------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| `shop_settings`             | Logo and contact details shown on posts and captions      | Own row: select, insert, update, delete                                  | App                                                              |
| `posts`                     | Drafts, exported, scheduled and published posts           | Own rows, limited by the guard trigger (section 4)                       | App (content), Edge Functions (Instagram fields, publish states) |
| `instagram_accounts`        | Connected Instagram account and long-lived token          | Own row: select (all columns except `access_token`), delete (disconnect) | `instagram-oauth`, token refresh                                 |
| `instagram_media_stats`     | Cached statistics per Instagram media                     | None (no grants)                                                         | `instagram-insights`; read by `instagram-media`                  |
| `post_image_analyses`       | Cached AI features per image hash and model configuration | Own rows: select                                                         | `analyze-post-image`                                             |
| `post_image_analysis_links` | Which post or media used an analysis                      | Own rows: select                                                         | `analyze-post-image`                                             |
| `recommendation_snapshots`  | History of recommendations shown to the user              | Own rows: select, insert; no update or delete                            | App                                                              |

### Storage buckets

| Bucket    | Public                                  | Policy                                                                         |
| --------- | --------------------------------------- | ------------------------------------------------------------------------------ |
| `posts`   | No (signed URLs, 1 hour)                | Read and write only inside the folder `<user_id>/`                             |
| `logos`   | Yes                                     | Write only inside `<user_id>/`                                                 |
| `ig-temp` | Yes (Instagram must download the image) | No browser write policies; Edge Functions upload and delete under random names |

## 3. Constraints and indexes

| Object                                                    | Rule                                                                                       |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `posts_status_check`                                      | `status` ∈ draft, exported, posted, scheduled, publishing, failed                          |
| `posts.type` check                                        | `post` or `story`                                                                          |
| `posts_paths_owned` (017)                                 | Every file path is null or starts with `<user_id>/`, has no `..` and no backslash          |
| `post_image_analyses_cache_idx`                           | Unique (user, image hash, provider, model, prompt version): one analysis per configuration |
| `post_image_analysis_links_*_idx`                         | Unique (user, post) and (user, media)                                                      |
| `post_image_analysis_links_target`                        | A link has a post or a media id                                                            |
| `recommendation_snapshots` unique                         | (user, dedupe key, algorithm version): the same recommendation is stored once per version  |
| `posts_user_created_idx`, `posts_user_status_updated_idx` | History lists per user and status, newest first                                            |
| `posts_status_scheduled_at_idx`                           | Scheduler: due posts                                                                       |
| `instagram_accounts_ig_user_id_idx`                       | Lookups by Instagram account                                                               |

## 4. Business rules in the database (migration 020)

The `posts_guard` trigger checks every insert, update and delete made by browser roles (`authenticated`,
`anon`). Edge Functions (service role) and `SECURITY DEFINER` functions are not restricted by it.

- **Server-only columns:** `ig_media_id`, `ig_permalink`, `ig_stats`, `ig_stats_at`, `ig_deleted_at`, `schedule_error`. A browser may only clear `schedule_error`.
- **New rows** start as `draft`, `exported` or `scheduled`.
- **Allowed changes:**
  - `draft` → `draft`, `exported`, `scheduled`
  - `exported` → `exported`, `draft`, `scheduled`
  - `scheduled` → `scheduled`, `draft`
  - `failed` → `scheduled`, `draft`
- **Locked rows:** `publishing` and `posted` rows cannot be changed, and `publishing` rows cannot be deleted.
- **Other rules:** a scheduled row needs `scheduled_at`, and the owner of a row cannot change.

### Limits

| Function                                     | Meaning                                                        |
| -------------------------------------------- | -------------------------------------------------------------- |
| `post_limit(status)`                         | 5 drafts, 20 posted rows per user                              |
| `posts_over_limit(status, keep, user, room)` | The rows beyond the limit, oldest first, with their file paths |

`posts_over_limit` is the single rule used by the app (before saving, so it can delete files first), by
`instagram-scheduler`/`instagram-publish`, and by the safety-net triggers `posts_draft_limit` and
`posts_posted_limit`. A separate trigger keeps at most 20 rows per Instagram account in
`instagram_media_stats`.

### Scheduler support (migrations 015 and 021)

pg_cron calls `instagram-scheduler` every 5 minutes through pg_net. Migration 015 creates the shared secret in Vault. `check_scheduler_secret(text)` checks it, and only the service role may execute that function.

Migration 015 schedules the job against one hosted function URL. That file is not edited. Migration 021 replaces the job command so each run reads Vault secret `instagram_scheduler_url` and uses the hosted URL only when that secret is missing or empty. `supabase/seed.sql` sets the local URL during `supabase start` and `supabase db reset`. Seed is not applied by `supabase db push`, so the hosted project keeps the 015 URL until the secret is set there. The secret value is not stored in git.

## 5. Migrations

Migrations are plain SQL, numbered and idempotent. Apply them in order. Never edit a migration that has
already been applied; every change is a new file. The full history is in
[`supabase/migrations/README.md`](../supabase/migrations/README.md).

```bash
# Local: a fresh database with every migration applied
npx supabase@3.4.0 start          # first time
npx supabase@3.4.0 db reset       # re-apply from scratch

# Hosted project: link once, then push new migrations
npx supabase@3.4.0 link --project-ref <ref>
npx supabase@3.4.0 db push
```

The project has historically applied migrations by pasting them into the dashboard SQL Editor, and that
still works. Do not edit migration 015 to change the project URL. Apply migration 021, then set Vault
secret `instagram_scheduler_url` on that project if it should not use the hosted fallback.

## 6. Tests

`supabase/tests/database/` holds the pgTAP tests (run with `npx supabase@3.4.0 test db`):

- `rls.test.sql` (28 tests): user B cannot read, change or delete user A's rows in any table or in the `posts` bucket. Anonymous visitors read nothing. The token column is hidden even from its owner. Server-only tables reject browser access.
- `post_rules.test.sql` (25 tests): every rule in section 4, plus the limit functions and triggers.
- `scheduler.test.sql` (5 tests): the cron job exists, its command reads `instagram_scheduler_url`, the hosted URL remains the fallback, and a browser cannot take the publishing lock or change another user's schedule.
