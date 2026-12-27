# N Mobile – Architecture

## Folder tree

```
src/
  main.jsx                 fonts, mounts <App>; ?test exposes window.__nm for render scripts
  styles/index.css         Tailwind layers + global styles
  app/
    App.jsx                auth gate (splash -> config notice | login | app)
    AppShell.jsx           home / posts / settings screens + bottom nav (calls initStores)
    initStores.js          wires the stores to the outside world, resets them on sign-out
    EditorScreen.jsx       editor steps layout (header, preview, step, sticky action)
    navigation.js          editor steps (TABS) and bottom nav (NAV)
  components/
    ui/                    Logo, Mark, MarkShape, Modal, Spinner, BusyOverlay, ErrorBoundary, ImageLightbox, Switch, Toast
    layout/                BottomNav, EditorHeader, PreviewBar, StickyAction
    canvas/PostCanvas.jsx  canvas preview of a template
  features/
    auth/components/       Auth, NewPassword (Supabase email/password)
    editor/
      steps/               PhotoStep, TemplateStep, ThemeStep, DetailsStep, PublishStep
      components/          Chips
      store/               designStore, photoStore, captionStore (zustand; screens subscribe with selectors)
      lib/                 caption.js, aiCaption.js, fields.js, specFields.js, exportActions.js
    drafts/store/          draftStore (save queue, autosave, reopen / new / delete)
    posts/store/           postsStore (list, refresh, Instagram permalink lookup)
    instagram/store/       instagramStore (account, feed, stats, publish, schedule)
    settings/store/        settingsStore (contact, logo, Supabase sync)
    auth/store/            authStore (signed-in user, set once by App.jsx)
    ui/store/              toastStore (say())
    templates/             index.js (TEMPLATES, renderTo, fontsReady)
      shared/blocks.js     formatting (smartCase, normOffer, fmtPrice), text stack layout, spec icons
      shared/pro.js        light/dark "pro" scene, two-tone title, product placement, pills
      shared/silk.js       deep-red / full-red silk wave background, glow
      shared/kit.js        safe zones, contact footer, outline text
      shared/overlay.js    helpers of the "Mbi foto" templates
      shared/meta.js       regions, vector flags, device fields; shared/styles.js
      designs/             18 templates in 14 files: one file each, except mbifoto.js (the 5 "Mbi foto" ones)
    themes/                data/themes.json, themes.js (seasonal palettes + headline fonts), themeIcons.js, components/ThemeCard
    posts/
      components/          HomePage, PostsPage, ScheduleModal (+ schedule/), AIAdsAdvisor, AIRecommendationCard, StatsGrid, ReconnectNotice
      api/postsApi.js      posts table + storage
      lib/                 limits.js, schedule.js, scheduleCalendar.js, promote.js, igFeed.js, localPosts.js
    settings/              components/SettingsPage.jsx, api/settingsApi.js
    instagram/api/instagram.js   OAuth start/finish, account, disconnect, publish, permalinks, insights, media
  hooks/useHistoryNav.js   phone/browser Back button without a router
  lib/
    errors.js              console + optional Sentry reporting (VITE_SENTRY_DSN)
    supabase/              client.js, functions.js (invokeFn + friendlyError)
    storage/               localStorage.js (LS), photoStore.js (IndexedDB)
    image/                 bgRemove.js, imageUtils.js (loadImg, readFile, shrink, shrinkJpeg, toBlob)
    canvas/                draw.js (photo analysis, cutout, logo), decor.js, logoGeom.js
supabase/
  schema.sql, migrations/001..017
  config.toml              JWT check settings (two AI functions, scheduler)
  functions/               9 edge functions (see below) + _shared/{common,publish}.ts
  functions/tests/         Deno tests
.github/workflows/ci.yml   lint + Vitest + build (check), Deno tests (edge-functions)
scripts/                   icons, render (test PNGs), ui-screens, logo-sheet
```

## Data flow

Photo -> `prepPhoto` (max 1600 px) -> `floodRemove` when the background is plain -> `HTMLImageElement` in the editor's `photoStore` -> `PostCanvas` calls
`renderTo(canvas, tpl, type, theme, data)` -> template draw function. The same function renders
the preview and the export (JPEG/PNG blob), so preview equals output.
Photos with a uniform light background are analysed (`photoBg`) and cut out (`cutout`, edge flood fill
with soft alpha), so products sit cleanly on any background and are not cropped (contain-fit). The "Mbi foto" templates
instead fill the whole post with the photo. Busy backgrounds can be removed with AI (`bgRemove.js`, on request).

## State

Small zustand stores (one per domain, see `features/*/store/`) own the editor state; cross-domain actions call other stores through `getState()`, and `app/initStores.js` wires the effects that sync with the outside world (fonts, localStorage, Supabase, timers). Persistent small values (CTA, info, logo cache)
go through `LS` (localStorage, `nm_` prefix). Screens are local state in `AppShell.jsx` (no router).

## Storage layers

- localStorage: preferences, logo/contact cache, Instagram feed cache, and the device-only posts list (metadata + thumbnail,
  max 40 rows of which 5 drafts). Used without an account, or when saving to the server fails.
- IndexedDB (`lib/storage/photoStore.js`, database `nm_photos`, store `blobs`): the photos of those device-only rows, keyed
  `<post id>:photo`, `:photo2` and `:orig` (original before background removal). Reopening a post looks here first, then on
  the server. Photos that older versions kept in localStorage are moved here at start (`migrateLegacyPhotos`).
- Supabase tables: `shop_settings` (logo, contact), `posts`, `instagram_accounts`, `instagram_media_stats` (server only),
  `ad_analyses`. Buckets: private `posts` (signed URLs), public `ig-temp` (temporary images for Instagram), optional `logos`
  (created by `schema.sql`; the app keeps the logo in `shop_settings.logo`).

At most 5 drafts and 20 published posts are kept per user (`features/posts/lib/limits.js`). The app and the scheduler remove
the oldest rows with their files before saving; the triggers of migrations 013 and 014 are the safety net in the database.

## Edge functions

| Function | Called by | Purpose |
| --- | --- | --- |
| `instagram-oauth` | app | exchanges the login code for a long-lived token and stores it |
| `instagram-publish` | app | publishes a JPEG now (feed post or story) |
| `instagram-scheduler` | `pg_cron`, every 5 minutes | publishes planned posts whose time has come |
| `instagram-refresh` | a daily job, set up by hand | refreshes tokens that expire within 10 days |
| `instagram-permalink` | app | finds missing links of already published posts |
| `instagram-insights` | app | reads statistics and caches them |
| `instagram-media` | app | lists what is on the connected account; detects posts deleted on Instagram |
| `generate-caption` | app | writes an Albanian caption with Groq ("Gjenero me AI") |
| `analyze-ad` | app | AI Ads Advisor: rates image + caption of up to 3 posts with a Groq vision model |

The functions called by the app check the signed-in user themselves (`userFrom`). `instagram-refresh` expects the service role
key as bearer token. `instagram-scheduler` checks the `x-scheduler-secret` header; the cron job sends no `Authorization` header,
so the gateway's JWT check is turned off for it in `config.toml` (`verify_jwt = false`).

Function secrets: `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, `INSTAGRAM_REDIRECT_URI`, `GROQ_API_KEY`; optional
`GROQ_TEXT_MODEL`, `GROQ_VISION_MODEL`, `ALLOWED_ORIGIN`.

## Publishing to Instagram

`_shared/publish.ts` is used by both `instagram-publish` and `instagram-scheduler`:

1. upload the JPEG to `ig-temp`, 2. create the media container, 3. check its status up to 20 times, 2 s apart,
4. `media_publish`, 5. read the permalink (one retry), then delete the temporary file.

Without `FINISHED` in step 3 nothing is published and a `PublishError` is thrown. If the answer of step 4 is lost or unreadable,
the result is unknown (`UnknownResultError`): it is never retried, and the app asks the user to check Instagram before posting
again. An error returned by Instagram itself is a normal failure. After step 4 the post is live, so a failed
permalink lookup only gives `permalink: null` and a failed cleanup is only logged.

### Planned posts

- `schedulePost` uploads the final image and saves the row as `scheduled` with `scheduled_at` (at least 10 minutes ahead; times
  are shown in the `Europe/Budapest` time zone). Planned posts exist only on the server.
- Every 5 minutes `pg_cron` calls the function through `pg_net`. The project address (`project_url`, migration 017) and the
  shared secret (`instagram_scheduler_secret`, migration 015) are read from Vault on each run.
- Up to 3 due posts per run. Each one is locked by the update `scheduled` -> `publishing`; a row taken by another run is skipped.
- Error before the post is live: `failed`, with the reason in `schedule_error`. The user can pick a new time or cancel.
- Published: old posted rows are removed, then the row becomes `posted`. If saving fails, or the publish result is unknown, the
  row stays `publishing`.
- Rows left in `publishing` for 15 minutes become `failed` with a message asking the user to check Instagram first, because the
  post may be live.

## Themes and new templates

Themes live in `features/themes/data/themes.json` (colors, decoration id, badge, caption titles, hashtags, date window); `suggestTheme()` picks the nearest holiday inside its window, else the season. New decorations are in `lib/canvas/decor.js` and draw only on the back layer near the edges. New templates (`offer2, stock, diagonal, detail, duo, pricehero, specsheet, cards`) and the five "Mbi foto" ones (`ov-title, ov-bar, ov-min, ov-deal, ov-glass`) use `shared/kit.js` (safe zones, contact footer, outline text); most of the first eight also use `shared/styles.js`. Extra optional fields are kept in `posts.extra` (migration 005).

## Spec fields

RAM, storage, camera, battery and screen are separate fields in `features/editor/lib/specFields.js`. They are serialized into the existing `posts.spec` text column (`"12GB RAM | 256GB | 48MP | 5000mAh"`), so no migration is needed; `parseSpec` converts old free-text specs back into fields (unknown parts are kept as "extra").

## Drafts

`draftStore` autosaves a draft 2.5 s after the last change (`persist("draft")`): signed in, the row in `posts` gets `status=draft`, a JPEG preview and the original photo (`photo_path`); offline, localStorage keeps up to 5 drafts with the photos in IndexedDB. Export/share calls `remember()`, which turns the same row into `status=exported`; only a direct Instagram publish gives `status=posted`. Device fields (`code`, `region`, `noActive`) are drawn by `shared/meta.js` (vector flags) inside the common text stack, so every template shows them.

## Security

- RLS on all tables; users only see their own rows.
- `instagram_accounts.access_token` is not granted to `anon`/`authenticated` (column-level grants);
  only edge functions read it with the service role.
- The Instagram login is accepted only if the `state` in the URL equals the one saved in this browser when the login started.
- The scheduler secret is generated in Vault (migration 015) and checked with `check_scheduler_secret` (service role only).
- `INSTAGRAM_APP_SECRET` lives only as a function secret. Applied SQL is never edited; changes are new migrations.

## Tests

- `npm test` (Vitest, 12 files): caption, spec fields, text formatting, post limits, schedule and calendar, promote suggestion,
  Instagram feed merge, Instagram login state, server error messages, error boundary, Back navigation.
- `supabase/functions/tests/` (Deno, 4 files): `publish.ts`, `instagram-publish`, `instagram-scheduler`, `instagram-oauth`. Supabase and Instagram are
  simulated through `globalThis.fetch`; the tests run without `--allow-net`. The command is in `README.md`.
- Render/screenshot scripts in `scripts/` are run by hand.

## Tech debt

- The automated tests never call the live Instagram API.
- The Deno tests cover 3 of the 9 edge functions plus the shared publishing code.
- `ig-temp` files are deleted after publishing, but failures may leave files behind (no cleanup job).
- Old template ids saved in posts fall back to the first template.

## Next steps

Cleanup job for `ig-temp`, carousel posts, tests for the other edge functions.
