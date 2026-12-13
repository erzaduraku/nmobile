# N Mobile – API Reference

The backend has two kinds of API:

1. **The generated REST API (PostgREST)** for plain data access. The app uses it through `supabase-js`, and Row Level Security plus the migration 020 guard trigger decide what each request may do. See [DATABASE.md](DATABASE.md).
2. **Eight Edge Functions** (Deno, TypeScript) for operations that need a secret, call Instagram or Groq, or run on a timer. They are documented below.

## Conventions

- **URL:** `POST https://<project>.supabase.co/functions/v1/<name>`. Locally, the base is `http://127.0.0.1:54321/functions/v1/`.
- **Authentication:** user-facing functions need `Authorization: Bearer <user access token>`. `supabase.functions.invoke()` adds it automatically. Each function verifies the token itself and acts only on that user's data.
- **Body:** JSON.
- **CORS:** `OPTIONS` answers the preflight request.
- **Errors:** `{ "error": string, "code"?: string, "details"?: object }` with a meaningful status. Messages meant for the user are in Albanian. The app maps errors to friendly text in `src/features/instagram/instagram.js` (`friendlyError`).
- **Code layout:** `<name>/index.ts` only calls `Deno.serve(handler)`. The logic is in `<name>/handler.ts`. Shared code is in `_shared/` (`common.ts`: CORS, JSON, JWT check, token refresh; `publish.ts`: publishing; `vision.ts`: Groq).
- **Tests:** `supabase/functions/tests/` (28 integration tests against a local Supabase).

| Function                                      | Caller          | Purpose                                         |
| --------------------------------------------- | --------------- | ----------------------------------------------- |
| [`instagram-oauth`](#instagram-oauth)         | App (user)      | Connect an Instagram account                    |
| [`instagram-publish`](#instagram-publish)     | App (user)      | Publish a saved post now                        |
| [`instagram-scheduler`](#instagram-scheduler) | pg_cron         | Publish due scheduled posts                     |
| [`instagram-media`](#instagram-media)         | App (user)      | List what is on the connected Instagram account |
| [`instagram-insights`](#instagram-insights)   | App (user)      | Fetch statistics for published posts            |
| [`instagram-permalink`](#instagram-permalink) | App (user)      | Find links of already-published posts           |
| [`instagram-refresh`](#instagram-refresh)     | Operator / cron | Refresh tokens that expire soon                 |
| [`analyze-post-image`](#analyze-post-image)   | App (user)      | AI visual features of a post image              |

---

## instagram-oauth

Exchanges the OAuth `code` for a long-lived Instagram token and stores it for the calling user.

**Request:** `{ "code": string }`. The app sends it only after the OAuth `state` has matched.

**Steps:**

1. Exchange the code for a short-lived token, using `INSTAGRAM_APP_SECRET`.
2. Exchange that for a long-lived token (about 60 days).
3. Read `/me`.
4. Upsert `instagram_accounts`.

**200:** `{ "username": string, "scopes": string | null, "missingInsights": boolean }`. The token is never returned.

| Status                                               | When                                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 401                                                  | No or invalid user token                                                                   |
| 400 `code: exchange \| scope \| redirect \| account` | Instagram rejected the code, permissions or redirect URI, or the account could not be read |
| 500                                                  | Saving failed                                                                              |

Secrets: `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, `INSTAGRAM_REDIRECT_URI`.

## instagram-publish

Publishes one of the caller's saved posts to Instagram. The server owns the whole operation and its final
database state.

**Request:** `{ "post_id": uuid }`. The row must belong to the caller and have status `draft` or `exported`. Its `image_path` must contain the final JPEG.

**Steps:**

1. Lock the row: `status → publishing` (a conditional update, so only one call can win).
2. Download `image_path` from the private bucket and upload a copy to `ig-temp`.
3. Create a media container (caption and type are taken from the stored row), wait for `FINISHED`, then call `media_publish`.
4. Save `status = posted` and `ig_media_id` as soon as Instagram returns the id. Then save the permalink, prune old posted rows, and delete the temporary copy.

**200:** `{ "id": string, "permalink": string | null, "already"?: true }`. `already` means the row was published before; the stored result is returned and nothing is published again.

| Status           | When                                                                                                                                |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 400              | Missing or invalid `post_id`; no Instagram account; no image; Instagram rejected the image. The row returns to its previous status. |
| 401              | Not logged in                                                                                                                       |
| 404              | The post does not exist or belongs to another user                                                                                  |
| 409 `code: busy` | The row is already being published, or is scheduled                                                                                 |
| 500              | Unexpected error. If Instagram had already accepted the post, the call still returns 200 with the media id.                         |

## instagram-scheduler

Called every 5 minutes by pg_cron (migrations 015 and 021). No user token is involved. The job URL is Vault secret `instagram_scheduler_url` when that secret is set, and the hosted URL from migration 015 otherwise.

**Authentication:** the header `x-scheduler-secret` must match the Vault secret (`check_scheduler_secret`). Otherwise the function returns 403.

**Steps:**

1. Rows left in `publishing` that already have a media id become `posted`.
2. Rows left in `publishing` for more than 15 minutes without one become `failed`, with a message asking the user to check Instagram before scheduling again.
3. Up to 3 `scheduled` rows with `scheduled_at ≤ now` are locked and published, using the same code as `instagram-publish`. Each becomes `posted`, or `failed` with `schedule_error`.

**200:** `{ "processed": number, "results": [{ "id", "posted"?, "error"?, "skipped"? }] }`

Deploy with `--no-verify-jwt`, because the caller sends no JWT.

## instagram-media

Lists the media on the caller's connected Instagram account: the feed (paginated) and active stories.
This includes posts made outside the app.

**Request:** `{ "limit"?: 1–100 (default 50), "known"?: string[] }`. `known` holds the media ids of the app's posted rows. Ids that Instagram reports as deleted are marked with `posts.ig_deleted_at`.

**200:** `{ "account": { "ig_user_id", "username" }, "media": Media[], "deleted": string[] }`. Each `Media` has the Graph API fields plus cached `stats` when they are available.

Expected failures answer **200** with `{ "error", "code": "not_connected" | "reconnect" | "instagram" }`, so the app can show a clear message. 401: not logged in.

## instagram-insights

Fetches statistics for the caller's published posts.

**Request:** `{ "items": [{ "id": post id, "media_id": string }] }` (at most 60).

**Steps:**

1. For each item, read the like and comment counts, then `/insights` (views, reach, saved, shares, total interactions). If one metric is rejected, the others are fetched one by one.
2. Cache the results on `posts.ig_stats` (only for the caller's rows) and in `instagram_media_stats`.

**200:** `{ "stats": { [id]: Stats }, "needsReconnect": boolean, "errors": { [id]: string }, "deleted": string[] }`. `needsReconnect` means the statistics permission is missing.

| Status | When                    |
| ------ | ----------------------- |
| 400    | Instagram not connected |
| 401    | Not logged in           |

## instagram-permalink

Finds the Instagram link of posts that were published before links were stored.

**Request:** `{ "items": [{ "id", "media_id"?, "caption"?, "at"? }] }` (at most 30).

With a `media_id`, the function asks Instagram for the link. Without one, it matches the account's recent
media by caption, then by time (±10 minutes). Found links are saved on the caller's rows only.

**200:** `{ "links": { [id]: permalink }, "profile": string | null }`. 400: not connected. 401: not logged in.

## instagram-refresh

Refreshes every stored token that expires within 10 days. User-facing functions also refresh a token
when they use it.

**Authentication:** `Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>`. Any other caller gets 403.

**200:** `{ "refreshed": number }`. This function is not scheduled yet.

## analyze-post-image

Extracts visual features from a post image with a Groq vision model, and caches them by image hash.

**Request:** either of:

- `{ "post_id": uuid }`: one of the caller's posts. The image is read from the private bucket.
- `{ "media_id": digits }`: a media of the caller's Instagram account. The image URL is taken from the Graph API; any URL the browser sends is ignored. The URL must be on `cdninstagram.com` or `fbcdn.net`. Redirects are not followed, and the image may be at most 8 MB.

**Steps:**

1. Hash the image (SHA-256).
2. Return the cached analysis for (user, hash, provider, model, prompt version) if there is one.
3. Otherwise call Groq with a strict JSON schema, validate the answer (enums, booleans, 0–1 confidences, 0–100 area, hex colours), store it, and link it to the post or media.

**200:** `{ "configured": true, "cached": boolean, "analysis": Row, "link": { post_id, media_id, analysis_id } }`, or `{ "configured": false }` when `GROQ_API_KEY` is not set.

| Status                 | When                                                                                                             |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 400                    | No id; the image is missing, empty or larger than 8 MB; Instagram not connected                                  |
| 401                    | Not logged in                                                                                                    |
| 404                    | Invalid id format, another user's post, a media that is not on the account, or an image outside the allowed CDNs |
| 429 `code: rate_limit` | Groq free-plan limit reached (not retried)                                                                       |
| 502 `code: failed`     | The model did not return usable JSON. Nothing is stored.                                                         |

Secrets: `GROQ_API_KEY`; optional `IMAGE_ANALYSIS_MODEL`.
