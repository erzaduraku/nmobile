# Edge Function integration tests

These tests call the real request handler of each Edge Function (`<function>/handler.ts`) against a
**local Supabase** started with the Supabase CLI. Auth, PostgREST with RLS, Storage and the database
are real. Only the external services (Instagram Graph API, Groq) are replaced, through `mockExternal()`
in `helpers.ts`. An unexpected external call fails the test.

| File                          | Covers                                                                                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `instagram-publish.test.ts`   | Login required, input validation, another user's post, server-side result, no second publish, parallel calls, rollback on failure, scheduled rows |
| `instagram-scheduler.test.ts` | Vault secret check, due vs. future rows, recovery of interrupted rows, missing Instagram account                                                  |
| `analyze-post-image.test.ts`  | Login and ownership, id validation, Instagram CDN allow-list, model-output validation, hash cache, missing key, rate limit                        |
| `instagram-auth.test.ts`      | OAuth code exchange (success and failure), token never readable from the browser, refresh endpoint restricted to the service role                 |
| `instagram-media.test.ts`     | Login required, anon key rejected, not connected, feed mock, deleted flag only on the caller row                                                  |
| `instagram-insights.test.ts`  | Login required, not connected, statistics stored on the caller row only                                                                           |
| `instagram-permalink.test.ts` | Login required, not connected, permalink stored on the caller row only                                                                            |

## Run locally

```bash
npx supabase@3.4.0 start                      # Docker must be running
eval "$(npx supabase@3.4.0 status -o env)"    # API_URL, ANON_KEY, SERVICE_ROLE_KEY

# The tests read the SUPABASE_* names. CI maps the status variables the same way.
export SUPABASE_URL="$API_URL"
export SUPABASE_ANON_KEY="$ANON_KEY"
export SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY"
# Optional. If SCHEDULER_SECRET is unset, the scheduler tests read Vault through DB_URL
# (the local database URL from `supabase status -o env`, password postgres).
export DB_URL="$DB_URL"

deno test --allow-all supabase/functions/tests/    # or: npm run test:functions
```

Without a local Deno install, run the same command in Docker. Use `host.docker.internal` so the
container can reach Supabase on the host:

```bash
docker run --rm -v "$PWD/supabase/functions:/fn" -w /fn \
  -e SUPABASE_URL=http://host.docker.internal:54321 \
  -e SUPABASE_ANON_KEY -e SUPABASE_SERVICE_ROLE_KEY -e SCHEDULER_SECRET \
  denoland/deno:2.1.4 deno test --allow-all tests/
```

Every test creates its own users and rows, so the tests do not depend on each other. To start from an
empty database, run `npx supabase@3.4.0 db reset`.
