# N Mobile – Instagram Post Studio

N Mobile is a Progressive Web App (PWA) for a mobile-phone retail shop. A shop employee uploads a product photo. The app removes the background, places the product into a branded template and writes the Instagram caption. The post can then be downloaded, shared, published to Instagram, or scheduled. After posts are published, the app reads Instagram statistics and suggests which templates, themes and formats perform best.

The user interface is in Albanian. The code, comments and technical documentation are in English.

---

## Table of Contents

1. [Purpose and Objectives](#1-purpose-and-objectives)
2. [Key Features](#2-key-features)
3. [Technology Stack](#3-technology-stack)
4. [System Architecture](#4-system-architecture)
5. [Folder Structure](#5-folder-structure)
6. [Prerequisites](#6-prerequisites)
7. [Installation and Setup](#7-installation-and-setup)
8. [Environment Variables](#8-environment-variables)
9. [Database Setup and Migrations](#9-database-setup-and-migrations)
10. [Running the Application](#10-running-the-application)
11. [API Reference (Edge Functions)](#11-api-reference-edge-functions)
12. [Authentication and Authorization](#12-authentication-and-authorization)
13. [Testing](#13-testing)
14. [Deployment](#14-deployment)
15. [CI/CD](#15-cicd)
16. [Screenshots](#16-screenshots)
17. [Known Limitations and Future Work](#17-known-limitations-and-future-work)
18. [Further Documentation](#18-further-documentation)

---

## 1. Purpose and Objectives

Small shops post product offers on Instagram every day. Doing this by hand means editing a photo, designing a layout, writing a caption with hashtags and contact details, and publishing at the right time.

The project aims to:

- **Make post creation fast and consistent.** A post is made in five guided steps from one photo.
- **Publish directly.** Posts go to the shop's Instagram account (feed or story), immediately or at a scheduled time.
- **Keep work safe.** Drafts are saved automatically and synced between devices for signed-in users.
- **Learn from results.** The app collects engagement statistics and gives data-based recommendations.
- **Keep each shop's data private.** Data is isolated per user at the database level using Row Level Security.

## 2. Key Features

| Area                 | Functionality                                                                                                                                                                        | Main source                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| Photo                | Upload, automatic downscaling, background removal in the browser (flood fill for plain backgrounds, ML model otherwise), undo to the original                                        | `src/features/editor/PhotoTab.jsx`, `src/lib/bgRemove.js`, `src/lib/canvas/draw.js` |
| Templates            | 14 designs, each in Post (1080×1350) and Story (1080×1920) formats. The preview and the export use the same renderer                                                                 | `src/features/templates/`                                                           |
| Themes               | Seasonal and holiday palettes; a theme is suggested from the current date                                                                                                            | `src/features/themes/themes.json`, `themes.js`                                      |
| Details              | Model (auto-capitalized), price, offer, structured specs (RAM, storage, camera, battery, screen), model code, region, "No Active", colors, condition and more. Reusable option chips | `src/features/editor/DetailsTab.jsx`, `options.js`, `specFields.js`                 |
| Caption              | Generated caption with hashtags, contact footer and Instagram length and tag limits                                                                                                  | `src/features/editor/caption.js`                                                    |
| Drafts               | Autosaved 2.5 s after the last edit. Up to 5 drafts per user, oldest removed first                                                                                                   | `src/hooks/useEditor.jsx`, `src/features/posts/postsApi.js`                         |
| Export               | Download PNG/JPEG or use the system share sheet                                                                                                                                      | `src/features/editor/PublishTab.jsx`                                                |
| Instagram publishing | Connect a professional account with OAuth, publish feed posts or stories                                                                                                             | `src/features/instagram/instagram.js`, `supabase/functions/instagram-*`             |
| Scheduling           | Plan a post for a time in the shop's time zone (Europe/Budapest). A server job publishes it                                                                                          | `src/features/posts/ScheduleModal.jsx`, `supabase/functions/instagram-scheduler`    |
| Post history         | All / Drafts / Posted, including posts made outside the app, with statistics and links to Instagram                                                                                  | `src/features/posts/PostsTab.jsx`, `HomePage.jsx`                                   |
| Insights             | Engagement metrics, AI image analysis, pattern detection and recommendations per format                                                                                              | `src/features/insights/`, `supabase/functions/analyze-post-image`                   |
| Settings             | Shop logo, phone, WhatsApp, address, Instagram handle; connect or disconnect Instagram                                                                                               | `src/features/settings/`                                                            |
| Device-only mode     | Works without an account or backend; data stays in localStorage and IndexedDB                                                                                                        | `src/app/App.jsx`, `src/lib/photoStore.js`                                          |
| PWA                  | Installable on Android and iOS, offline app shell                                                                                                                                    | `vite.config.js` (vite-plugin-pwa)                                                  |

## 3. Technology Stack

### Frontend

| Technology                                                                      | Role                                               |
| ------------------------------------------------------------------------------- | -------------------------------------------------- |
| React 18                                                                        | User interface (function components and hooks)     |
| Vite 6                                                                          | Dev server and production bundler                  |
| Tailwind CSS 3, PostCSS, Autoprefixer                                           | Styling                                            |
| lucide-react                                                                    | Icons                                              |
| @fontsource (Inter, Montserrat, Bebas Neue, Barlow Condensed, Playfair Display) | Self-hosted fonts for templates                    |
| HTML Canvas 2D                                                                  | Template rendering and export                      |
| @imgly/background-removal, onnxruntime-web                                      | Machine-learning background removal in the browser |
| vite-plugin-pwa / Workbox 7                                                     | Service worker and web app manifest                |
| IndexedDB, localStorage                                                         | Offline drafts, photos and preferences             |

### Backend

| Technology                                 | Role                                                                                             |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Supabase Auth                              | Email and password accounts, email confirmation, password reset                                  |
| Supabase PostgREST                         | Direct, RLS-protected access from the browser to the database                                    |
| Supabase Storage                           | Private `posts` bucket (signed URLs), public `logos` and `ig-temp` buckets                       |
| Supabase Edge Functions (Deno, TypeScript) | Server logic that needs secrets: Instagram OAuth, publishing, statistics, scheduler, AI analysis |
| Instagram Graph API (Instagram Login)      | Publishing and insights                                                                          |
| Groq API (vision model)                    | Visual feature extraction from post images                                                       |

### Database

| Technology                              | Role                                                               |
| --------------------------------------- | ------------------------------------------------------------------ |
| PostgreSQL (Supabase)                   | Data storage                                                       |
| Row Level Security, column-level grants | Per-user authorization                                             |
| PL/pgSQL triggers                       | Limits on drafts, posted rows and cached statistics                |
| pg_cron, pg_net, Supabase Vault         | Calls the scheduler every 5 minutes using a secret stored in Vault |

### Tooling

| Tool                                               | Role                                              |
| -------------------------------------------------- | ------------------------------------------------- |
| ESLint 9 (react, react-hooks plugins)              | Linting                                           |
| Vitest 4, jsdom, fake-indexeddb                    | Unit and component tests                          |
| Node.js built-in test runner (`node --test`)       | Algorithm and guard tests                         |
| Playwright                                         | End-to-end tests                                  |
| GitHub Actions, CodeQL, Gitleaks, Dependabot       | CI and security scanning                          |
| sharp, Node scripts that drive Chrome (`scripts/`) | Icon generation, template renders, UI screenshots |

## 4. System Architecture

N Mobile uses a **Backend-as-a-Service** architecture. There is no custom application server:

- Simple data reads and writes (posts, settings) go straight from the browser to Supabase's REST layer (PostgREST). Row Level Security policies in PostgreSQL decide what each user may access.
- Operations that need a secret (Instagram tokens, the Groq key) or must run without a user (scheduling) are Supabase Edge Functions.

```mermaid
flowchart LR
  browser[Browser_PWA]
  editor[useEditor]
  rest[PostgREST_and_RLS]
  edge[Edge_Functions]
  db[(PostgreSQL)]
  store[Storage]
  cron[pg_cron]
  ig[Instagram_Graph]
  groq[Groq]
  browser --> editor
  editor --> rest
  editor --> edge
  rest --> db
  edge --> db
  edge --> store
  cron --> edge
  edge --> ig
  edge --> groq
```

The browser keeps device-only drafts in localStorage and IndexedDB. Signed-in reads and writes go through `supabase-js` with the user JWT. Secrets stay in Edge Functions. The other diagrams (data model, sign-in, publishing, and the scheduler) are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

### Main data flows

- **Create a post.** Photo → `useEditor` → `PostCanvas` → `renderTo(canvas, template, type, theme, data)` → blob. The same function draws the preview and the exported file.
- **Save a draft.** `savePost()` uploads files to `posts/<user_id>/…`, then upserts the `posts` row. The client generates the row id, so retries never create duplicates.
- **Publish now.** The browser saves the row with the final JPEG, then calls `instagram-publish` with the row id. The function locks the row by changing it from `draft`/`exported` to `publishing`, copies the image to the temporary public bucket `ig-temp`, creates a media container, waits until the container is `FINISHED`, and publishes it. It saves `ig_media_id` as soon as Instagram returns it, then the permalink, and deletes the temporary file. If publishing fails before Instagram accepts the post, the row returns to its previous status. The manual and scheduled paths share this code (`_shared/publish.ts`).
- **Scheduled publish.** pg_cron → `instagram-scheduler` (checks the Vault secret). The scheduler locks the row by changing it from `scheduled` to `publishing`, publishes it, and stores `ig_media_id`.
- **Insights.** `instagram-insights` and `instagram-media` cache statistics. `analyze-post-image` caches AI features keyed by image hash. The client-side modules in `src/features/insights/` compute patterns and recommendations, which are saved in `recommendation_snapshots`.

A more detailed description is in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## 5. Folder Structure

```
nmobile/
├── .github/
│   ├── workflows/            ci.yml, codeql.yml, security.yml, supabase-security.yml
│   └── dependabot.yml
├── docs/
│   ├── ARCHITECTURE.md       Architecture, use cases and sequence diagrams
│   ├── DATABASE.md           ER diagram, tables, rules and migrations
│   ├── API.md                Edge Function reference
│   └── INSTAGRAM_SETUP.md    Meta / Instagram app setup
├── e2e/                      Playwright tests (device-only mode)
│   └── backend/              Full-stack Playwright test against local Supabase
├── public/                   PWA icons and favicon
├── scripts/                  Vitest launcher, icon generation, template renders, UI screenshots
├── src/
│   ├── main.jsx              Entry point (fonts, mounts <App>)
│   ├── index.css             Tailwind layers and shared classes
│   ├── app/                  App.jsx (auth gate), Editor.jsx (screens, navigation), tabs.js
│   ├── hooks/useEditor.jsx   Editor state and actions
│   ├── components/ui/        Reusable UI: Modal, Spinner, Logo, PostCanvas, OptionChips, ImageLightbox
│   ├── features/
│   │   ├── auth/             Sign in / sign up / reset, set new password
│   │   ├── editor/           Photo, Template, Details, Publish steps; caption and option logic
│   │   ├── templates/        Template registry, shared drawing kits, one file per design
│   │   ├── themes/           Theme data and theme picker
│   │   ├── posts/            Home page, post history, scheduling, Supabase posts API, limits
│   │   ├── instagram/        OAuth, publishing and media client; security guards
│   │   ├── insights/         Metrics, patterns, recommendations, reports
│   │   └── settings/         Shop settings page and API
│   └── lib/                  Supabase client, storage helpers, IndexedDB, canvas utilities
├── supabase/
│   ├── config.jsonc          Supabase CLI 3 configuration for the local stack
│   ├── schema.sql            Initial schema (same as migration 001)
│   ├── migrations/           001–021 numbered SQL migrations + README
│   ├── seed.sql              Local Vault URL for the scheduler (not applied by db push)
│   ├── tests/database/       pgTAP tests: RLS, post rules, scheduler job
│   └── functions/            Edge Functions (index.ts entry, handler.ts logic), _shared helpers
│       └── tests/            Deno integration tests for the Edge Functions
├── .env.example              Template for local environment variables
├── vite.config.js, vitest.config.js, playwright.config.js, playwright.supabase.config.js, eslint.config.js,
└── tailwind.config.js, postcss.config.js
```

## 6. Prerequisites

| Requirement                                             | Version / notes                                                                          |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Node.js                                                 | 22 is the version used in CI (`.github/workflows/ci.yml`); 18+ is the minimum for Vite 6 |
| npm                                                     | Bundled with Node.js                                                                     |
| Supabase project                                        | Free tier is enough. Optional: the app runs in device-only mode without it               |
| Supabase CLI 3.4.0 (`npx supabase@3.4.0`)               | Local stack, backend tests and deployment of Edge Functions                              |
| Docker Desktop                                          | Only for the local Supabase stack and the backend tests                                  |
| Deno 2                                                  | Only for the Edge Function tests (or run them in the `denoland/deno` Docker image)       |
| Meta developer app (Instagram API with Instagram Login) | Only for direct Instagram publishing and insights                                        |
| Groq API key                                            | Only for AI image analysis                                                               |
| Google Chrome                                           | Only for the helper scripts in `scripts/`                                                |

## 7. Installation and Setup

```bash
git clone <repository-url>
cd nmobile
npm install
cp .env.example .env.local     # then fill in the values (see section 8)
npm run dev                     # http://localhost:5173
```

If `.env.local` is missing or empty, the app still starts. It shows "Hyrja nuk është konfiguruar" (sign-in not configured) and offers **"Vazhdo pa llogari"** (continue without an account), which stores everything on the device.

### Supabase project setup

1. Create a project at <https://supabase.com>.
2. Apply the database migrations (section 9).
3. In **Project Settings → API**, copy the _Project URL_ and the _anon public_ key into `.env.local`.
4. In **Authentication → URL Configuration**, set the _Site URL_ to the app's address (for example `http://localhost:5173` or your Vercel URL). Confirmation and password-reset emails link back to this address.
5. Restart `npm run dev`.

### Local backend (optional, no cloud account needed)

With Docker running, the whole backend can run on your machine:

```bash
npx supabase@3.4.0 start          # Postgres, Auth, Storage, REST, Edge runtime; applies every migration
npx supabase@3.4.0 status         # shows the API URL (http://127.0.0.1:54321) and the anon key
```

Put the local API URL and anon key in `.env.local`, then run `npm run dev`. Sign-ups do not need email confirmation locally. Studio (database UI) is at <http://127.0.0.1:54323>. Stop the stack with `npx supabase@3.4.0 stop`.

### Instagram and AI setup (optional)

Follow [`docs/INSTAGRAM_SETUP.md`](docs/INSTAGRAM_SETUP.md) to create the Meta app, set the function secrets and deploy the Edge Functions (see also section 14).

## 8. Environment Variables

### Frontend (`.env.local`, read by Vite at build time)

These values end up in the browser bundle. They are public by design. Never put secrets here.

| Variable                      | Required      | Description                                       |
| ----------------------------- | ------------- | ------------------------------------------------- |
| `VITE_SUPABASE_URL`           | For accounts  | Supabase project URL                              |
| `VITE_SUPABASE_ANON_KEY`      | For accounts  | Supabase anon (public) key. RLS protects the data |
| `VITE_INSTAGRAM_APP_ID`       | For Instagram | Instagram app id used to start OAuth              |
| `VITE_INSTAGRAM_REDIRECT_URI` | For Instagram | OAuth redirect URL. Must be the app's own origin  |

### Edge Function secrets (set with `supabase secrets set`, never with the `VITE_` prefix)

| Secret                                      | Used by            | Description                                                        |
| ------------------------------------------- | ------------------ | ------------------------------------------------------------------ |
| `INSTAGRAM_APP_ID`                          | instagram-oauth    | Instagram app id                                                   |
| `INSTAGRAM_APP_SECRET`                      | instagram-oauth    | Instagram app secret                                               |
| `INSTAGRAM_REDIRECT_URI`                    | instagram-oauth    | Must match `VITE_INSTAGRAM_REDIRECT_URI`                           |
| `GROQ_API_KEY`                              | analyze-post-image | Groq API key. Without it, analysis returns `{ configured: false }` |
| `IMAGE_ANALYSIS_MODEL`                      | analyze-post-image | Optional model override                                            |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | all functions      | Provided automatically by Supabase                                 |

The scheduler secret is created inside Supabase Vault by migration `015` and is never stored in the repository. `.env.example` contains placeholders only; `.env` and `.env.local` are git-ignored.

## 9. Database Setup and Migrations

Migrations are plain SQL files in `supabase/migrations/`, numbered `001`–`021`. They are written to be **idempotent** (safe to run again). Apply them **in order** in the Supabase dashboard: **SQL Editor → New query → paste → Run**. A fresh local database applies the same files through `supabase start`. Details are in [`docs/DATABASE.md`](docs/DATABASE.md).

| Migration | Purpose                                                                                                                                                                                                    |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 001       | `shop_settings` table, RLS, public `logos` bucket (same as `schema.sql`)                                                                                                                                   |
| 002       | `posts` table, RLS, private `posts` bucket with per-user folder policies                                                                                                                                   |
| 003       | `instagram_accounts` (the token column cannot be read by browser roles), `ig-temp` bucket                                                                                                                  |
| 004–009   | Draft status, device fields, `extra` JSON, permalink, second photo, `exported` status, original photo                                                                                                      |
| 010–012   | Cached Instagram statistics, granted scopes, shared media statistics, deleted-on-Instagram flag                                                                                                            |
| 013–014   | Triggers limiting drafts (5), posted rows (20) and cached statistics (20 per account)                                                                                                                      |
| 015       | Scheduling statuses, pg_cron job, Vault secret, `check_scheduler_secret()`                                                                                                                                 |
| 016, 018  | AI image analysis cache and links to posts or media                                                                                                                                                        |
| 017       | CHECK constraint: every file path must sit in the owner's folder                                                                                                                                           |
| 019       | `recommendation_snapshots` (insert and read own rows only)                                                                                                                                                 |
| 020       | Business rules for `posts`, enforced for browser roles: server-only Instagram and scheduler columns, allowed status changes, locked `publishing`/`posted` rows, one shared limit rule (`posts_over_limit`) |
| 021       | The cron job reads `instagram_scheduler_url` from Vault and falls back to the hosted URL from 015                                                                                                          |

Rules (from `supabase/migrations/README.md`):

- Never edit a migration that has already been applied, including 015. Every change is a new numbered file.
- Migration 015 hard-codes one hosted function URL. Migration 021 reads Vault secret `instagram_scheduler_url` at run time and uses that hosted URL only when the secret is empty. Local `supabase/seed.sql` sets the secret to `http://127.0.0.1:54321/functions/v1/instagram-scheduler`. Do not put production keys in the seed.

**Main tables:** `shop_settings` (1:1 with user), `posts` (N per user), `instagram_accounts` (1:1 with user), `instagram_media_stats` (per Instagram account and media), `post_image_analyses` → `post_image_analysis_links` → `posts`, `recommendation_snapshots` → `posts`. All user tables reference `auth.users(id)` with `on delete cascade`.

## 10. Running the Application

| Command                     | Description                                                                                                                                                                       |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`               | Vite dev server on all interfaces (`--host`), port 5173                                                                                                                           |
| `npm run build`             | Production build into `dist/`, including the service worker                                                                                                                       |
| `npm run preview`           | Serves the production build on port 4173                                                                                                                                          |
| `npm run lint`              | ESLint over `src`, `scripts`, `e2e` and the config files                                                                                                                          |
| `npm test`                  | Vitest unit tests, then `node --test` tests                                                                                                                                       |
| `npm run test:coverage`     | Same, with V8 coverage                                                                                                                                                            |
| `npm run test:e2e`          | Playwright device-only tests (dev server on port 5199, empty Supabase variables)                                                                                                  |
| `npm run test:e2e:supabase` | Playwright against a local Supabase (port 5198). Needs the local anon and service-role keys                                                                                       |
| `npm run test:functions`    | Deno tests for Edge Function handlers. Needs a local Supabase                                                                                                                     |
| `npm run test:db`           | pgTAP via Supabase CLI 3.4.0. Needs Docker                                                                                                                                        |
| `npm run icons`             | Generates the PWA icons                                                                                                                                                           |
| `npm run render-test`       | Renders every template × format × theme to PNG (needs Chrome; set `CHROME` to the browser path if needed and `OUT` for the output folder; `WHITE=1` and `NOPRICE=1` are variants) |

The "backend" does not need to run locally: the frontend talks to the hosted Supabase project configured in `.env.local`. Edge Functions are deployed to Supabase (section 14).

**Testing on a phone on the same Wi-Fi.** Open `http://<computer-ip>:5173`. The app works, but PWA installation and the share sheet need HTTPS, so they are not available this way.

## 11. API Reference (Edge Functions)

All functions are `POST` endpoints at `https://<project>.supabase.co/functions/v1/<name>`. User-facing functions need `Authorization: Bearer <user access token>`. The frontend sends this header automatically through `supabase.functions.invoke`. Errors are returned as `{ error: string }`, with an optional `code`.

| Function              | Auth                                | Request body                                                            | Response                                                                                                                                                                                                                                      |
| --------------------- | ----------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `instagram-oauth`     | User JWT                            | `{ code }`                                                              | `{ username, scopes, missingInsights }`. Exchanges the code for a long-lived token and stores it server-side                                                                                                                                  |
| `instagram-publish`   | User JWT                            | `{ post_id }` (a saved row of the caller, status `draft` or `exported`) | `{ id, permalink, already? }`. Locks the row (`publishing`), publishes its `image_path` from Storage, and saves `posted`, `ig_media_id` and `ig_permalink` on the server. Returns 409 `busy` while the row is being published or is scheduled |
| `instagram-media`     | User JWT                            | `{ limit?: ≤100, known?: string[] }`                                    | `{ account, media[], deleted[] }`. Feed and active stories, with cached statistics                                                                                                                                                            |
| `instagram-insights`  | User JWT                            | `{ items: [{ id, media_id }] }` (max 60)                                | `{ stats, needsReconnect, errors, deleted }`                                                                                                                                                                                                  |
| `instagram-permalink` | User JWT                            | `{ items: [{ id, media_id?, caption?, at? }] }` (max 30)                | `{ links, profile }`                                                                                                                                                                                                                          |
| `analyze-post-image`  | User JWT                            | `{ post_id }` or `{ media_id }`                                         | `{ configured, cached, analysis, link }`. Returns 429 when the Groq limit is reached                                                                                                                                                          |
| `instagram-refresh`   | `Bearer <service role key>`         | –                                                                       | `{ refreshed }`. Refreshes tokens that expire within 10 days                                                                                                                                                                                  |
| `instagram-scheduler` | `x-scheduler-secret` header (Vault) | –                                                                       | `{ processed, results }`. Called by pg_cron                                                                                                                                                                                                   |

Direct database access from the client (through `supabase-js`, protected by RLS) is in `src/features/posts/postsApi.js`, `src/features/settings/settingsApi.js`, `src/features/instagram/instagram.js` and `src/features/insights/api.js`.

## 12. Authentication and Authorization

- **Authentication.** Supabase Auth with email and password: sign up with email confirmation, sign in, password reset (`src/features/auth/`). The session is managed by `supabase-js`. `App.jsx` shows the login screen until a session exists, and loads the editor lazily after login.
- **Business rules in the database.** A trigger on `posts` (migration 020) rejects browser writes to Instagram and scheduler columns and any status change outside draft ↔ exported → scheduled ↔ draft. Rows that are `publishing` or `posted` are locked. Only Edge Functions (service role) can publish, and limits come from one SQL function (`posts_over_limit`).
- **Row Level Security.** RLS is enabled on every table. Users can select, insert, update and delete only rows where `user_id = auth.uid()`. Tables written only by the server (`post_image_analyses`, `post_image_analysis_links`, `instagram_media_stats`) give clients read access or none.
- **Secret isolation.** `instagram_accounts.access_token` is excluded from the column grants for the `authenticated` role, so the browser cannot read it. Only Edge Functions read it, using the service role.
- **Storage.** Files must be in a folder named after the user's id. Migration 017 also enforces this on the paths stored in `posts`.
- **Edge Functions.** Each user-facing function checks the JWT itself (`userFrom()` in `_shared/common.ts`) and filters every query by that user's id. The scheduler is protected by a random secret stored in Vault.
- **Instagram OAuth.** A random `state` value is stored before the redirect. The callback is rejected when the state is missing or different.
- **Roles.** There is one role: the shop account. There is no admin role.

## 13. Testing

The project has five test layers. The first three need nothing but Node.js. The last two run against a **local Supabase** (Docker), so Auth, RLS, Storage and the database are real.

| Layer                                    | Tool                             | Location                                                                      | Tests | Run                         |
| ---------------------------------------- | -------------------------------- | ----------------------------------------------------------------------------- | ----- | --------------------------- |
| Unit and component                       | Vitest (+ jsdom, fake-indexeddb) | `src/**/*.test.js(x)`                                                         | 70    | `npm test`                  |
| Algorithms and guards                    | `node --test`                    | `src/features/insights/insights.test.js`, `src/features/posts/guards.test.js` | 23    | `npm test`                  |
| Frontend E2E (device-only mode)          | Playwright                       | `e2e/*.spec.js`                                                               | 6     | `npm run test:e2e`          |
| Database: RLS, business rules, scheduler | pgTAP                            | `supabase/tests/database/*.test.sql`                                          | 58    | `npm run test:db`           |
| Edge Functions (integration)             | Deno test                        | `supabase/functions/tests/*.test.ts`                                          | 40    | `npm run test:functions`    |
| Full-stack E2E                           | Playwright + local Supabase      | `e2e/backend/*.spec.js`                                                       | 3     | `npm run test:e2e:supabase` |

### Running the backend tests

```bash
npx supabase@3.4.0 start            # Docker must be running; applies every migration
npx supabase@3.4.0 test db          # pgTAP: RLS isolation between users, posts business rules
npx supabase@3.4.0 status -o env    # API_URL, ANON_KEY, SERVICE_ROLE_KEY for the next commands
export SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=<ANON_KEY> SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY>
npm run test:e2e:supabase           # sign up → sign in → save draft → view → delete
```

The Edge Function tests also need `SCHEDULER_SECRET` and Deno (or Docker). See [`supabase/functions/tests/README.md`](supabase/functions/tests/README.md).

### What is covered

- **Frontend logic:** caption generation, option lists, insights metrics and patterns, promotion scoring, scheduling time zone, draft and posted limits, device storage, background removal, OAuth state and storage-path guards.
- **Authorization (pgTAP):** for every table and the `posts` bucket, user B cannot read, change or delete user A's data. Anonymous visitors read nothing. The Instagram token cannot be read from the browser, even by its owner. Server-only tables are closed to browsers.
- **Business rules (pgTAP):** browsers cannot write Instagram or scheduler fields, cannot make forbidden status changes, and cannot change rows while they are being published. The draft limit is applied by one shared rule.
- **Edge Functions (Deno):** login and ownership checks, input validation, publishing with the result stored on the server, no duplicate publish (including two parallel calls), rollback on failure, the scheduler's secret check and recovery, the image-analysis cache and model-output validation, the Instagram CDN allow-list, and OAuth token handling.
- **Full stack (Playwright):** a real account is created and signed in, and a draft is saved, listed and deleted through the UI. The test checks Postgres and Storage after each step.

### Notes

- `npm run test:e2e` clears the Supabase variables on purpose, so it tests device-only mode and never uses real credentials.
- Line coverage of the Vitest run is 17.87% (statements 15.08%). Canvas templates and React screens are covered by the E2E tests.
- Vitest is started through `scripts/vitest.mjs`. On Windows, a lowercase drive letter in the working directory (`c:\...`, as the VS Code terminal opens it) makes Vitest 4 load its runner twice, and every suite fails with `Cannot read properties of undefined (reading 'config')`. The launcher changes the drive letter to uppercase. On Linux and macOS it does nothing.

## 14. Deployment

There is no Docker configuration. The app is a static site plus Supabase.

### Frontend (Vercel or Netlify)

1. Connect the GitHub repository (or upload the `dist/` folder to Netlify Drop).
2. Build command: `npm run build`. Output directory: `dist`.
3. Add `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and, optionally, the two `VITE_INSTAGRAM_*` variables.
4. Add the deployed URL to Supabase **Authentication → URL Configuration**, and as the OAuth redirect URL in the Meta app.

### Backend (Supabase)

```bash
supabase login
supabase link --project-ref <project-ref>
supabase secrets set INSTAGRAM_APP_ID=... INSTAGRAM_APP_SECRET=... INSTAGRAM_REDIRECT_URI=https://<your-app>/
supabase secrets set GROQ_API_KEY=...            # optional
supabase functions deploy instagram-oauth
supabase functions deploy instagram-publish
supabase functions deploy instagram-media
supabase functions deploy instagram-insights
supabase functions deploy instagram-permalink
supabase functions deploy instagram-refresh
supabase functions deploy analyze-post-image
supabase functions deploy instagram-scheduler --no-verify-jwt
```

`instagram-scheduler` is called by pg_cron without a user JWT; it authenticates with its own `x-scheduler-secret` header. Database migrations are applied manually (section 9).

### Installing on a phone

The PWA installs only over HTTPS.

- **Android (Chrome):** menu ⋮ → _Add to Home screen / Install app_.
- **iPhone (Safari):** Share → _Add to Home Screen_.

## 15. CI/CD

| Workflow                | Name     | Trigger                                         | Jobs (these names are the status checks)                                                                                     |
| ----------------------- | -------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`                | CI       | Push and pull request to `main`                 | `Lint`, `Unit tests`, `Build`, `End-to-end tests`                                                                            |
| `security.yml`          | Security | Push and pull request to `main`, weekly, manual | `Secret scan` (Gitleaks CLI), `Dependency audit` (`npm audit --audit-level=high`), `Dependency review` on pull requests only |
| `codeql.yml`            | CodeQL   | Push and pull request to `main`, weekly, manual | `CodeQL` (`security-extended`, JavaScript and TypeScript)                                                                    |
| `supabase-security.yml` | Supabase | Push and pull request to `main`, manual         | `Database and functions`                                                                                                     |
| `dependabot.yml`        | —        | Weekly                                          | npm and GitHub Actions updates                                                                                               |

`Database and functions` starts a local Supabase with the CLI pinned to 3.4.0, using only keys from `supabase status`. It runs schema lint, `supabase db advisors --type security` against that local database (not `--remote`), pgTAP, the Deno handler tests, and the full-stack Playwright tests. It does not use hosted credentials. A new push to the same pull request cancels the previous run of that workflow.

Recommended required checks on `main`: `Lint`, `Unit tests`, `Build`, `End-to-end tests`, `Secret scan`, `Dependency audit`, `Dependency review`, `CodeQL`, `Database and functions`. Remove older names (`test`, `Secret Scanning (Gitleaks)`, `Dependency Vulnerability Scan`, `Pull Request Dependency Review`, `Analyze JavaScript`, `Supabase Database Checks`) so a renamed check cannot stay pending.

There is no automated deployment. Vercel builds from the repository if connected, and Edge Functions and migrations are deployed by hand (section 14). Local configuration is `supabase/config.jsonc` (CLI 3). There is no `config.toml`.

## 16. Screenshots

The repository does not contain screenshots. To generate them from a running dev server, use `node scripts/ui-screens.mjs` (UI screens) and `npm run render-test` (every template); both need Google Chrome. Add selected images under `docs/screenshots/` and link them here.

## 17. Known Limitations and Future Work

**Known limitations**

- Instagram tokens are protected by grants but are stored unencrypted.
- No rate limiting on Edge Functions (relevant for the Groq quota).
- Files in `ig-temp` can be left behind if publishing fails; there is no cleanup job. `instagram-refresh` is not scheduled, so tokens refresh only when they are used.
- No URL routing; screens are component state.
- The main JavaScript chunk is about 540 KB.
- Migrations are applied by hand, and there is one environment (no staging).

**Future work**

- Automate applying migrations to the hosted project, and add a staging project.
- Cleanup job for `ig-temp`, scheduled token refresh, token encryption, rate limiting.
- Carousel posts and URL routing.

## 18. Further Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) – system architecture, use cases, sequence diagrams, design decisions
- [`docs/DATABASE.md`](docs/DATABASE.md) – ER diagram, tables, security rules, migrations
- [`docs/API.md`](docs/API.md) – Edge Function reference (requests, responses, errors)
- [`supabase/functions/tests/README.md`](supabase/functions/tests/README.md) – running the Edge Function tests
- [`docs/INSTAGRAM_SETUP.md`](docs/INSTAGRAM_SETUP.md) – Meta app and Instagram API configuration
- [`supabase/migrations/README.md`](supabase/migrations/README.md) – migration rules and history
