# BUILD_REPORT — SplitMate

Built against `splitmate-build-prompt.md`, milestone by milestone. Everything below was actually executed in the build environment except where marked.

## What was built, per milestone

| # | Milestone | Status | Notes |
|---|---|---|---|
| 0 | Repo scaffold, Next.js 14 + TS strict + Tailwind, env validation, `/api/health`, `render.yaml`, `.env.example`, README | Done | `next build` serves 35 routes; `/api/health` returns 200 with config, 503 with the missing variable names. |
| 1 | Migrations + RLS + seed | Written, **not executed** | `0001`–`0006` (schema, indexes, RLS + helper functions, RPCs, triggers, storage). `scripts/seed.ts` is idempotent by construction (looks up before it inserts). No Supabase project was available here, so `supabase db push` / `npm run seed` still need a first run. |
| 2 | Auth: signup / login / logout / reset, middleware, guards, claim-or-create | Done | Supabase Auth email+password, magic link, password reset via `/auth/callback`. `claim_or_create_profile` links a placeholder on signup. Middleware refreshes cookies and gates `/dashboard`, `/friends`, `/groups`, `/plans`, `/activity`, `/account`, `/invite`, `/admin`. |
| 3 | Domain layer + unit suite | Done, green | 48 tests across money, splits, balances, simplify. Includes 500-case simplify fuzz, 40-case cross-scope consistency fuzz, group-settlement isolation, archived-plan edge cases. |
| 4 | Friends: list, add placeholder, add registered, requests, remove, invite email | Done | Add-by-name creates a placeholder + auto-accepted friendship; add-by-email creates a pending request; removal is blocked on a non-zero pairwise balance. |
| 5 | Groups: create, members from friends, roles, settings, archive, delete | Done | Owner/admin/member roles, promote/demote, removal blocked on a non-zero balance, typed-confirmation delete. |
| 6 | Plans: create inside a group, members from the group, settings, archive, mark settled, delete | Done | Plan members are restricted to active group members; creator is plan owner. |
| 7 | Expenses: all 5 split modes, edit, delete, restore, receipts, idempotency | Done | `create_expense` / `update_expense` RPCs recompute participants wholesale; the form shows a live "All ₹X assigned" / "₹Y left to assign" strip and disables Save when it does not balance. |
| 8 | Balances at plan **and** group level, settle up at both, simplify toggle, pairwise views, per-plan contribution breakdown | Done | Group Balances tab: summary strip, combined who-owes-whom, per-row Settle pre-scoped to the group, Settle all when one creditor remains, per-member table with expandable per-plan breakdown, archived toggle, group settlement history. |
| 9 | Public share link: create / revoke / regenerate, read-only page, rate limit, privacy projection | Done | `lib/share/public-plan.ts` is the single whitelist projection used by both the page and `/api/share/[token]`. `POST/PUT/PATCH/DELETE` → 405. `noindex,nofollow` + `X-Robots-Tag`. |
| 10 | Invites end to end + placeholder claiming | Done | `/invite/[token]` shows target, inviter, member names; email mismatch is explained instead of silently failing. |
| 11 | Admin panel: dashboard, users, groups, plans, expenses, settlements, invites, share links, audit, settings | Done | Recharts trend charts, env-health panel (booleans only), user create/edit/deactivate/delete/merge, expense amount edit with proportional rescale, force-settle, invite revoke, feature flags, broadcast banner. Every write logs `actor_type='admin'` with before/after. |
| 12 | Polish: empty/loading/error states, mobile tab bar, dark mode, a11y, e2e specs, README, NOTES, final build | Done except e2e execution | Skeleton/empty/error components, `min-h-[44px]` targets, bottom tab bar, cookie-persisted dark mode, focus rings, `aria-current`, `role="alert"` on errors, focus-trapped Radix dialogs. |

## Commands run and results

```
$ npx tsc --noEmit
(no output — 0 errors)

$ npx next lint
✔ No ESLint warnings or errors

$ npx vitest run
 ✓ tests/unit/balances.test.ts  (15 tests)
 ✓ tests/unit/splits.test.ts    (20 tests)
 ✓ tests/unit/simplify.test.ts  (5 tests)
 ✓ tests/unit/money.test.ts     (8 tests)
 Test Files  4 passed (4)
      Tests  48 passed (48)

$ npx next build
 ✓ Compiled successfully
 ƒ 35 routes + middleware (all dynamic, server-rendered on demand)
```

Runtime smoke test against the built server (no Supabase credentials in this environment):

```
GET  /api/health                 → 503 {"status":"degraded", env:{all false}}   (correct: unconfigured)
GET  /                           → 200 (landing page renders)
GET  /login                      → 200 ("Welcome back" present)
GET  /dashboard                  → 307 → /login?next=%2Fdashboard
GET  /api/share/<fake-token>     → 404 after fix (was 500 when unconfigured)
POST /api/share/<fake-token>     → 405
```

## What is stubbed or not verified

- **Database execution.** No Supabase project (and no local Postgres server) was available, so migrations, RPCs and the seed script are written and reviewed but not executed. This is the one acceptance item that still needs a real project.
- **Playwright e2e.** Four specs exist in `tests/e2e/` and are skipped unless `E2E_BASE_URL` is set. They were not run here.
- **Admin impersonation.** Read-only banner plumbing only; no admin control sets the flag (see NOTES.md deviation 5).
- **Notification inbox screen.** Notifications are written and counted; there is no dedicated list page.
- **Multi-currency.** Single currency per plan in v1, enforced server-side.

## Demo logins (after `npm run seed`)

| Role | Email | Password |
|---|---|---|
| Owner | `aisha@example.com` | `Password123!` |
| Member | `ravi@example.com` | `Password123!` |
| Member | `meera@example.com` | `Password123!` |
| Super admin | `admin@example.com` | `Admin@12345` |

Seed data: group **Goa Trip** with 5 members (3 registered, 2 placeholders — Kabir with an email, Sana without), plan **Goa Dec 2026** with 8 expenses covering all five split modes, one plan-level settlement, one active public share link and five activity rows.

## File count

137 TypeScript / TSX / SQL / config files (excluding `node_modules` and `.next`).
