# N Mobile – Architecture

## Folder tree

```
src/
  main.jsx                 fonts, mounts <App>; ?test exposes window.__nm for render scripts
  styles/index.css         Tailwind layers + global styles
  app/
    App.jsx                auth gate (splash -> config notice | login | app)
    AppShell.jsx           home / posts / settings screens + bottom nav (calls initStores)
    EditorScreen.jsx       editor steps layout (header, preview, step, sticky action)
    navigation.js          editor steps (TABS) and bottom nav (NAV)
  components/
    ui/                    Logo, Mark, MarkShape, Modal, Spinner, ImageLightbox, Switch, Toast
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
      designs/             hero, red, studio, catalog, bento (one file per template)
    themes/                data/themes.json, themes.js (seasonal palettes + headline fonts), themeIcons.js, components/ThemeCard
    posts/
      components/          HomePage, PostsPage, ScheduleModal (+ schedule/), AIAdsAdvisor, AIRecommendationCard, StatsGrid, ReconnectNotice
      api/postsApi.js      posts table + storage
      lib/                 limits.js, schedule.js, scheduleCalendar.js, promote.js, igFeed.js, localPosts.js
    settings/              components/SettingsPage.jsx, api/settingsApi.js
    instagram/api/instagram.js   OAuth start/finish, account, disconnect, publish, insights
  lib/
    supabase/              client.js, functions.js (invokeFn + friendlyError)
    storage/               localStorage.js (LS), photoStore.js (IndexedDB)
    image/                 bgRemove.js, imageUtils.js (loadImg, readFile, shrink, shrinkJpeg, toBlob)
    canvas/                draw.js (photo analysis, cutout, logo), decor.js, logoGeom.js
supabase/
  schema.sql, migrations/001..003, functions/{instagram-oauth,instagram-publish,instagram-refresh,_shared}
scripts/                   icons, render (test PNGs), ui-screens, logo-sheet
```

## Data flow

Photo -> `readFile`/`shrink` -> `HTMLImageElement` in `photoStore` -> `PostCanvas` calls
`renderTo(canvas, tpl, type, theme, data)` -> template draw function. The same function renders
the preview and the export (JPEG/PNG blob), so preview equals output.
Photos with a uniform light background are analysed (`photoBg`) and cut out (`cutout`, edge flood fill
with soft alpha), so products sit cleanly on any background and are never cropped (contain-fit).

## State

Small zustand stores (one per domain, see `features/*/store/`) own the editor state; cross-domain actions call other stores through `getState()`, and `app/initStores.js` wires the effects that sync with the outside world (fonts, localStorage, Supabase, timers). Persistent small values (CTA, info, logo cache)
go through `LS` (localStorage, `nm_` prefix). Screens are local state in `AppShell.jsx` (no router).

## Storage layers

- localStorage: preferences, offline post thumbnails (max 30) when Supabase is not configured.
- IndexedDB: not used.
- Supabase: `shop_settings` (logo), `posts` table + private `posts` bucket (signed URLs),
  `instagram_accounts`, public `ig-temp` bucket (temporary images for Instagram).
- Edge functions (Deno): OAuth code exchange, publishing, token refresh.

## Themes and new templates

Themes live in `features/themes/data/themes.json` (colors, decoration id, badge, caption titles, hashtags, date window); `suggestTheme()` picks the nearest holiday inside its window, else the season. New decorations are in `lib/canvas/decor.js` and draw only on the back layer near the edges. New templates (`offer2, stock, diagonal, detail, duo, pricehero, specsheet, cards`) share `shared/kit.js` (safe zones, contact footer, outline text) and `shared/styles.js`. Extra optional fields are kept in `posts.extra` (migration 005).

## Spec fields

RAM, storage, camera, battery and screen are separate fields in `features/editor/lib/specFields.js`. They are serialized into the existing `posts.spec` text column (`"12GB RAM | 256GB | 48MP | 5000mAh"`), so no migration is needed; `parseSpec` converts old free-text specs back into fields (unknown parts are kept as "extra").

## Drafts

`draftStore` autosaves a draft 2.5 s after the last change (`persist("draft")`): signed in, the row in `posts` gets `status=draft`, a JPEG preview and the original photo (`photo_path`); offline, localStorage keeps up to 10 drafts with a downscaled photo. Export/share/publish calls `remember()`, which turns the same row into `status=posted`. Device fields (`code`, `region`, `noActive`) are drawn by `shared/meta.js` (vector flags) inside the common text stack, so every template shows them.

## Security

- RLS on all tables; users only see their own rows.
- `instagram_accounts.access_token` is not granted to `anon`/`authenticated` (column-level grants);
  only edge functions read it with the service role.
- `INSTAGRAM_APP_SECRET` lives only as a function secret. Applied SQL is never edited; changes are new migrations.

## Tech debt

- Instagram flow is untested against the live API.
- No automated tests besides render/screenshot scripts.
- `ig-temp` files are deleted after publishing, but failures may leave files behind (no cleanup job).
- Old template ids saved in posts fall back to the first template.

## Next steps

Cleanup job for `ig-temp`, IndexedDB for offline full-size history, carousel posts, unit tests for formatting.
