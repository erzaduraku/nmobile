# N Mobile

React 18 + Vite PWA (JavaScript) for creating and publishing Instagram posts. Supabase provides auth, database,
storage and Deno edge functions; Vercel hosts the app. Architecture: `docs/ARCHITECTURE.md`.

## Branches and pull requests

### Branches

- Every change gets its own branch, even a one-line fix. Never commit on main.
- One branch per prompt or feature: `feat/<n>-<short-english-name>`; fixes: `fix/<short-english-name>`;
  docs: `docs/<name>`; setup: `chore/<name>`. Names are English, lowercase kebab-case.
- Before the first edit, run `git status` and `git branch --show-current`:
  - on main: create the new branch first;
  - on another feature branch with unrelated work: stop and ask me (finish/PR that one first, or stash).
- Start from an up-to-date main: `git switch main && git pull && git switch -c <branch>`
  (Windows PowerShell 5.1 has no `&&`: run the commands one by one).
- If a task grows into two unrelated changes, split them into two branches and two PRs.
- After I merge a PR: `git switch main && git pull`, delete the merged branch (`git branch -d <branch>`),
  then start the next branch from there.

### Commits

- Small, in English, Conventional Commits with a scope: `feat(scope): …`, `fix(scope): …`, `docs(scope): …`,
  `test(scope): …`, `chore(scope): …`. Scopes follow the folders: `editor`, `posts`, `instagram`, `templates`,
  `themes`, `drafts`, `db`, `functions`, `ci`, …
- One logical change per commit.
- Never commit `.env*` (except `.env.example`), secrets, `.claude/settings.local.json` or large binary files.

### Finishing a branch

1. Run `npm run check:quiet` (lint, unit tests, build, and the Deno edge function tests, which also type-check them).
   The app is plain JavaScript, so it has no typecheck of its own.
2. Review the full diff against main yourself and fix what you find.
3. Ask me exactly: "Push and open PR?"
4. Only after I say yes: `git push -u origin <branch>`, then `gh pr create --base main`, filling
   `.github/pull_request_template.md` in English: what was built (bullets), test results and how it was tested
   (only what really ran; say what was not tested), how to test (3–5 steps), database migrations (file names and
   whether they were pushed), differences from the design.

- The "What changed" block in the PR body is written by GitHub Actions: never write or edit it.
- Never merge, never push to main, never force-push. I merge on GitHub after the Vercel preview deploy is green,
  then I run `/code-review --comment`.
- One prompt per PR; split it if it would touch more than ~60 files.

### Code and database

- Do not delete existing components, routes or tables to make a task easier: hide or reuse them, and list anything
  that looks unused in the PR description.
- Code comments in English. UI text, error messages shown to the user and generated captions in Albanian.
- Database changes are new numbered files in `supabase/migrations/`; follow the rules in its `README.md`.
  I run them by hand in the Supabase SQL Editor. "Pushed: yes" only after I confirm that a file was run.

# Compact instructions

When compacting, keep: current phase, files changed, open questions, test status. Drop file contents and logs.
