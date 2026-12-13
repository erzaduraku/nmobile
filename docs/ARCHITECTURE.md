# N Mobile – System Architecture

This document describes how N Mobile is built, why it is built that way, and how the main workflows
move through the system. Diagrams use Mermaid and render on GitHub.

Related documents: [DATABASE.md](DATABASE.md) (data model and rules), [API.md](API.md) (Edge Functions),
[INSTAGRAM_SETUP.md](INSTAGRAM_SETUP.md) (Meta app configuration).

---

## 1. Architectural style

N Mobile is a **full-stack application on a Backend-as-a-Service (BaaS) platform**:

| Tier              | Implementation                                                                         | Responsibility                                                             |
| ----------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Presentation      | React 18 single-page app, installable as a PWA                                         | UI, canvas rendering, client-side image processing, offline drafts         |
| Application / API | Supabase PostgREST (generated REST API) + 8 Supabase Edge Functions (Deno, TypeScript) | CRUD through REST; operations that need secrets or must run without a user |
| Data              | PostgreSQL with Row Level Security, triggers and SQL functions; Supabase Storage       | Persistence, authorization and business rules                              |
| Platform services | Supabase Auth, pg_cron, pg_net, Vault                                                  | Accounts and sessions, scheduled jobs, secrets                             |
| External          | Instagram Graph API, Groq vision API                                                   | Publishing and statistics; image feature extraction                        |

**Why BaaS instead of a custom API server?**

- Most operations are plain CRUD on the user's own rows. PostgREST exposes them directly, and Row Level Security in PostgreSQL decides what each user may do. The authorization logic lives next to the data, and every client goes through it, with no way around it.
- The only code that needs a server is code that holds secrets (Instagram tokens, the Groq key) or runs on a timer. Those are small Edge Functions.
- **Business rules are enforced in the database, not trusted to the frontend.** Migration 020 adds a guard trigger and shared SQL functions. The frontend repeats some checks only to give the user faster feedback.

## 2. System context and deployment

```mermaid
flowchart LR
  user([Shop employee])
  subgraph Device["Phone or computer"]
    pwa["N Mobile PWA<br/>React + Canvas<br/>IndexedDB / localStorage"]
  end
  subgraph Host["Static hosting (Vercel / Netlify)"]
    dist["dist/ build<br/>HTML, JS, service worker"]
  end
  subgraph Supabase["Supabase project"]
    auth["Auth<br/>(email + password, JWT)"]
    rest["PostgREST<br/>REST API"]
    storage["Storage<br/>posts (private), logos, ig-temp"]
    fns["Edge Functions (Deno)<br/>oauth, publish, scheduler, insights,<br/>media, permalink, refresh, analyze"]
    db[("PostgreSQL<br/>RLS, triggers, SQL functions")]
    cron["pg_cron + pg_net<br/>every 5 min"]
    vault["Vault<br/>scheduler secret and URL"]
  end
  ig["Instagram Graph API"]
  groq["Groq vision API"]

  user --> pwa
  dist -- "HTTPS download / update" --> pwa
  pwa -- "JWT" --> auth
  pwa -- "REST + JWT (RLS)" --> rest
  pwa -- "upload / signed URLs" --> storage
  pwa -- "invoke + JWT" --> fns
  rest --> db
  storage --> db
  fns -- "service role" --> db
  fns --> storage
  cron -- "Vault URL + x-scheduler-secret" --> fns
  vault -.-> cron
  fns --> ig
  fns --> groq
  ig -- "downloads image" --> storage
```

## 3. Use cases

```mermaid
flowchart LR
  emp([Shop employee])
  timer([pg_cron timer])
  insta([Instagram])

  subgraph System["N Mobile"]
    uc1(Sign up / sign in / reset password)
    uc2(Create a post from a photo)
    uc3(Remove photo background)
    uc4(Choose template, theme and details)
    uc5(Save draft automatically)
    uc6(Download or share the image)
    uc7(Connect Instagram account)
    uc8(Publish to Instagram now)
    uc9(Schedule a post)
    uc10(Publish scheduled posts)
    uc11(View history and statistics)
    uc12(Get AI image analysis and recommendations)
    uc13(Manage shop settings and logo)
    uc14(Work without an account on one device)
  end

  emp --- uc1 & uc2 & uc5 & uc6 & uc7 & uc8 & uc9 & uc11 & uc12 & uc13 & uc14
  uc2 -. includes .-> uc3
  uc2 -. includes .-> uc4
  uc8 --- insta
  uc10 --- insta
  timer --- uc10
```

| Actor                      | Use cases                                                       |
| -------------------------- | --------------------------------------------------------------- |
| Shop employee (signed in)  | All except "Publish scheduled posts"                            |
| Shop employee (no account) | Create, edit, save on device, download or share (uc2–uc6, uc14) |
| pg_cron timer              | Publish scheduled posts (uc10)                                  |
| Instagram                  | Receives published posts; supplies media lists and statistics   |

## 4. Frontend architecture

```
src/
  main.jsx                 fonts, mounts <App>
  app/App.jsx              entry gate: splash → config notice | Auth | Editor (lazy)
  app/Editor.jsx           screens (home, editor steps, posts, settings) and bottom navigation
  hooks/useEditor.jsx      editor state and actions, passed to every screen as `ed`
  features/<area>/         one folder per feature: UI components + API module + pure logic + tests
  components/ui/           shared presentational components
  lib/                     Supabase client, IndexedDB store, canvas helpers, background removal
```

- **Rendering:** `PostCanvas` calls `renderTo(canvas, template, type, theme, data)`. The same function draws the preview and the exported image, so what the user sees is what gets published.
- **State:** a single hook (`useEditor`) owns the editor state. Screens are component state; there is no URL router.
- **Data access:** feature API modules (`postsApi.js`, `settingsApi.js`, `instagram.js`, `insights/api.js`) are the only code that talks to Supabase.
- **Offline / device-only mode:** without Supabase configuration, or when the server cannot be reached, drafts are kept in localStorage and photos in IndexedDB. Publishing and scheduling always need the server.

## 5. Post lifecycle

The `posts.status` column is a state machine. The database guard (migration 020) allows browsers only the
transitions drawn with solid lines. Dashed transitions are made only by Edge Functions (service role).

```mermaid
stateDiagram-v2
  [*] --> draft: browser insert
  [*] --> exported: browser insert
  [*] --> scheduled: browser insert
  draft --> exported: download / share
  exported --> draft: edit again
  draft --> scheduled: schedule
  exported --> scheduled: schedule
  scheduled --> draft: cancel
  failed --> scheduled: new time
  failed --> draft: cancel
  draft --> publishing: instagram-publish (lock)
  exported --> publishing: instagram-publish (lock)
  scheduled --> publishing: instagram-scheduler (lock)
  publishing --> posted: Instagram returned media id
  publishing --> draft: manual publish failed
  publishing --> exported: manual publish failed
  publishing --> failed: scheduled publish failed / interrupted
  posted --> [*]: delete from app history
```

`publishing` and `posted` rows cannot be changed from the browser. A row in `publishing` cannot be deleted.

## 6. Key workflows

### 6.1 Sign in and save a draft

```mermaid
sequenceDiagram
  autonumber
  actor U as Employee
  participant A as PWA (React)
  participant Au as Supabase Auth
  participant S as Storage
  participant R as PostgREST
  participant D as PostgreSQL

  U->>A: email + password
  A->>Au: signInWithPassword
  Au-->>A: session (JWT)
  U->>A: photo, template, details
  Note over A: autosave 2.5 s after the last edit
  A->>R: rpc posts_over_limit('draft', id)
  R->>D: SELECT (RLS: own rows only)
  D-->>A: drafts beyond the limit (with file paths)
  A->>S: remove old files, then DELETE old rows
  A->>S: upload <user_id>/<id>-draft-<v>.jpg (policy: own folder)
  A->>R: upsert posts row (status = draft)
  R->>D: INSERT … ON CONFLICT (RLS + guard trigger + path CHECK)
  D-->>A: 201 / 200
  A->>R: list posts (signed URLs for files)
  A-->>U: draft appears under Postimet
```

### 6.2 Publish now (manual)

The backend owns the whole operation. The browser never writes `posted` or the Instagram fields.

```mermaid
sequenceDiagram
  autonumber
  actor U as Employee
  participant A as PWA
  participant R as PostgREST / Storage
  participant F as instagram-publish
  participant D as PostgreSQL
  participant I as Instagram Graph API

  U->>A: Posto në Instagram
  A->>R: save row (status draft) + final JPEG (image_path)
  A->>F: POST { post_id } + user JWT
  F->>F: verify JWT → user
  F->>D: UPDATE status = 'publishing' WHERE id, user_id, status ∈ {draft, exported}, ig_media_id IS NULL
  alt no row updated
    F-->>A: 409 busy (already publishing / scheduled) or stored result
  end
  F->>R: download image_path (must be in the user's folder)
  F->>R: upload copy to public ig-temp bucket
  F->>I: POST /media (image_url, caption)
  loop until FINISHED (max ~40 s)
    F->>I: GET container status
  end
  F->>I: POST /media_publish
  I-->>F: media id
  F->>D: status = posted, ig_media_id (saved immediately, retried)
  F->>I: GET permalink
  F->>D: ig_permalink; prune oldest posted rows (posts_over_limit)
  F->>R: delete ig-temp copy
  F-->>A: { id, permalink }
  A-->>U: "U postua në Instagram"
  Note over F,D: on failure before Instagram accepted the post, the row returns to its previous status
```

### 6.3 Scheduled publish

```mermaid
sequenceDiagram
  autonumber
  participant C as pg_cron (every 5 min)
  participant V as Vault
  participant F as instagram-scheduler
  participant D as PostgreSQL
  participant I as Instagram

  C->>V: read scheduler secret and instagram_scheduler_url
  Note over C,V: migration 021. Empty URL falls back to the hosted URL from migration 015
  C->>F: POST (x-scheduler-secret) via pg_net
  F->>D: rpc check_scheduler_secret(secret)
  alt wrong secret
    F-->>C: 403
  end
  F->>D: publishing rows with media id → posted
  F->>D: publishing rows older than 15 min without media id → failed
  F->>D: SELECT up to 3 scheduled rows with scheduled_at ≤ now
  loop each due row
    F->>D: lock: scheduled → publishing
    F->>I: container → wait → media_publish (same code as 6.2)
    F->>D: posted + ig_media_id, or failed + schedule_error
  end
```

### 6.4 Connect Instagram (OAuth)

```mermaid
sequenceDiagram
  autonumber
  actor U as Employee
  participant A as PWA
  participant IG as Instagram OAuth
  participant F as instagram-oauth
  participant D as PostgreSQL

  U->>A: Lidh Instagramin
  A->>A: state = random UUID (localStorage)
  A->>IG: redirect /oauth/authorize (client_id, scope, state)
  IG-->>A: redirect back ?code&state
  A->>A: state must equal the saved value
  A->>F: POST { code } + user JWT
  F->>IG: code → short-lived token (app secret)
  F->>IG: short-lived → long-lived token (~60 days)
  F->>IG: GET /me (user id, username)
  F->>D: upsert instagram_accounts (token stored server-side)
  F-->>A: { username, scopes, missingInsights }
  Note over A,D: the browser can read username and scopes, never access_token (column grants)
```

### 6.5 Image analysis and recommendations

```mermaid
sequenceDiagram
  autonumber
  participant A as PWA (insights)
  participant F as analyze-post-image
  participant D as PostgreSQL
  participant S as Storage
  participant G as Groq vision API

  A->>F: POST { post_id } or { media_id } + JWT
  F->>D: owner check (post) / Graph API check (media, CDN allow-list)
  F->>S: download image bytes
  F->>F: SHA-256 hash
  F->>D: cached analysis for (user, hash, provider, model, prompt)?
  alt cached
    F-->>A: { cached: true, analysis }
  else not cached
    F->>G: image + JSON schema
    G-->>F: features
    F->>F: validateVision (enums, ranges, colours)
    F->>D: insert analysis + link to post/media
    F-->>A: { cached: false, analysis }
  end
  A->>A: patterns + recommendations (src/features/insights)
  A->>D: insert recommendation_snapshots (own rows, deduplicated)
```

## 7. Security model

| Layer             | Mechanism                                                                                                                                                                                                                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication    | Supabase Auth (email + password). Every user-facing Edge Function verifies the JWT itself (`userFrom()`).                                                                                                                                                                          |
| Data isolation    | RLS on every table (`auth.uid() = user_id`). Storage policies limit files to the folder `<user_id>/`. Migration 017 enforces the same rule on stored paths.                                                                                                                        |
| Business rules    | Migration 020 guard trigger: server-only columns, allowed status transitions, locked `publishing`/`posted` rows.                                                                                                                                                                   |
| Secrets           | Instagram tokens: column grants hide `access_token` from browser roles. `INSTAGRAM_APP_SECRET` and `GROQ_API_KEY` are function secrets. The scheduler secret and, from migration 021, the function URL are in Vault. Local `supabase/seed.sql` sets the URL to the local function. |
| Third-party input | Instagram media URLs are only fetched from Instagram/Facebook CDNs, without following redirects, with a size cap. Model output is validated against fixed enums and ranges.                                                                                                        |
| OAuth             | A random `state` is checked before the code is exchanged. A missing saved state is rejected.                                                                                                                                                                                       |
| Verification      | 53 pgTAP tests (RLS and rules), 28 Edge Function integration tests, 1 full-stack E2E test, CodeQL, Gitleaks, npm audit.                                                                                                                                                            |

Known gaps: Instagram tokens are not encrypted at rest, Edge Functions have no rate limiting, CORS
allows any origin, and some 500 responses still include the internal error text. See the README,
section 17.

## 8. Error handling and reliability

- Edge Functions answer with `{ error, code? }` and a meaningful status (400, 401, 403, 404, 409, 429, 500, 502). The frontend turns these into Albanian messages (`friendlyError` in `instagram.js`).
- **Publishing is idempotent.** The status lock prevents parallel publishes. A stored `ig_media_id` prevents a second publish. The scheduler recovers rows that a crash left in `publishing`.
- Autosaves are serialized (one save at a time). A failed server save falls back to the device and tells the user.
- The safety-net triggers keep the draft and posted limits even if an old app version skips pruning.
