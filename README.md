# SplitMate

Split expenses with friends, flatmates and trip groups — without the awkward maths.

SplitMate is a single-service Next.js app (App Router + TypeScript) backed by Supabase (Postgres, Auth, Storage) and deployable free on Render.

What it does:

- **Groups → plans → expenses.** A group is a shared wallet (a trip, a flat, a wedding). A plan is one event inside it.
- **People without accounts.** Add a friend by name only. They can be in expenses immediately. If they later sign up with the same email, every friendship, group, plan and balance links itself to them.
- **Five split modes.** Equally, exact amounts, percentages, shares, or an itemised bill with tax spread proportionally. Participant shares always sum to the expense total to the paise — enforced in the database function *and* in the UI.
- **Balances at plan, group and global level**, computed by one pure function so the three views can never disagree. Nets always sum to zero.
- **Settle up at plan level or at group level.** A group-level settlement clears the combined debt across every plan and leaves each plan's own balances untouched.
- **Debt simplification** — the fewest payments that clear everything, as a display projection that never mutates data.
- **A public read-only share link per plan**, revocable and regenerable, with an explicit column whitelist (no emails, phones, ids, notes or receipts).
- **A full admin back office** with an audit trail of every change.

---

## 1. Setup (from zero, copy-pasteable)

### 1.1 Create the Supabase project

1. Go to <https://supabase.com/dashboard> → **New project** (free tier).
2. Choose a region close to you (Mumbai/Singapore), set a database password, wait for provisioning.
3. **Project Settings → API** — copy:
   - Project URL → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon` public key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` secret key → `SUPABASE_SERVICE_ROLE_KEY` (server only — never expose it)

### 1.2 Run the migrations

Either with the Supabase CLI:

```bash
npm i -g supabase
supabase link --project-ref <your-project-ref>
supabase db push
```

or paste the files in `supabase/migrations/` into the dashboard **SQL Editor**, in order:

```
0001_init.sql        extensions, enums, tables
0002_indexes.sql     indexes
0003_rls.sql         row level security + helper functions
0004_functions.sql   create_expense, update_expense, claim_or_create_profile, merge_profiles, ...
0005_triggers.sql    updated_at triggers, invite expiry
0006_storage.sql     private "receipts" bucket + read policy
```

### 1.3 Create the storage bucket

`0006_storage.sql` already inserts the private `receipts` bucket (5 MB limit, image/PDF only) and its read policy. If your project forbids inserts into `storage.buckets` from SQL, create it by hand: **Storage → New bucket → name `receipts` → Public: off**.

### 1.4 Configure and run locally

```bash
cp .env.example .env.local     # fill in the three Supabase values
npm install
npm run seed                   # demo users, group, plan, 8 expenses, a share link
npm run dev                    # http://localhost:3000
```

`npm run seed` prints the demo logins and URLs when it finishes. It is idempotent — running it twice does not duplicate anything.

### 1.5 Deploy to Render

1. Push the repo to GitHub.
2. Render → **New → Blueprint** → pick the repo (`render.yaml` is included).
3. Paste `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_APP_URL` (your Render URL).
4. Deploy. Health check: `/api/health`.

### 1.6 Create the first admin

Locally (recommended):

```bash
# add ADMIN_BOOTSTRAP_EMAIL and ADMIN_BOOTSTRAP_PASSWORD to .env.local first
npm run create-admin
```

Then log in normally and open `/admin`. There is no separate admin login — the role is checked server-side on every request.

### 1.7 Post-deploy checklist

- [ ] `/api/health` returns `{"status":"ok"}` (503 means an env var is missing).
- [ ] Sign up, log out, log back in, reset password.
- [ ] Add a friend by name only, create a group with them, add an expense, check the balance.
- [ ] Open a plan → Settings → create a public link → open it in a private window (no emails visible, nothing editable).
- [ ] Log in as the admin → `/admin` → edit an expense → `/admin/audit` shows before/after.
- [ ] On a 375 px viewport, confirm no horizontal scrolling.

---

## 2. Free-tier realities this app is designed around

| Constraint | How the app handles it |
|---|---|
| Render free web services sleep after ~15 min idle and cold-start in 30–60 s | Loading skeletons on every list, friendly copy, no assumption of instant response. Add a free uptime pinger if cold starts matter. |
| 512 MB RAM, single instance | No background workers, no in-process queues. All heavy work happens inline in the request. |
| Ephemeral filesystem | Receipts go to Supabase Storage via signed upload URLs. Nothing is written to disk. |
| Supabase free pauses after ~1 week of inactivity | Any traffic wakes it; the health endpoint is the cheapest ping. |
| 500 MB database / 1 GB storage | 5 MB upload cap, soft deletes everywhere, explicit column lists on every query. |
| No cron on Render free | Nothing in v1 needs it. Invite expiry is a function (`expire_stale_invites`) run on demand or by `pg_cron` if you add it. |
| Single instance only | The rate limiter is in-memory (documented in NOTES.md). Multi-instance would need Redis, which is out of scope. |

---

## 3. Architecture

```
Browser ──► Next.js (App Router, one Render service)
              ├─ Server Components: read via service-role client after a guard
              ├─ Server Actions: validate (zod) → authorise → RPC → audit → notify
              ├─ /api/health, /api/admin/*, /api/share/[token]
              └─ Middleware: refreshes the Supabase session cookie, gates /app + /admin
                          │
                          ▼
                    Supabase (Postgres 15, Auth, Storage)
                      ├─ migrations 0001–0006
                      ├─ RPCs: create_expense, update_expense, claim_or_create_profile,
                      │        merge_profiles, plan_ledger, register_share_view
                      └─ RLS on every table (defence in depth)
```

Money and balance logic is pure TypeScript in `lib/domain/` and is the only place balances are computed:

| File | Responsibility |
|---|---|
| `money.ts` | parse/format minor units, ₹10 crore cap, never a float |
| `splits.ts` | equal / exact / percentage / shares / items, largest-remainder rounding |
| `balances.ts` | `computeBalances(ledger, {kind:'plan'\|'group'\|'global'})` — one function, three scopes |
| `simplify.ts` | greedy debt simplification (≤ n−1 transfers), display only |

Pages call `computeBalances` and render the result; nothing recomputes balances a second way, so the dashboard, a group and a plan can never disagree.

### Authorisation

Every mutation starts with a guard from `lib/auth/guards.ts`:

```ts
requireProfile()                     // signed in, active, has a profile
requirePlanMember(planId, {role})     // member of that plan, optionally owner/admin
requireGroupMember(groupId, {role})
requireAdmin('super_admin' | 'support')
```

A hidden button is not security: the same checks run in the server action, again inside the SQL RPC (payer and participants must be active plan members), and again in RLS if a session-scoped client is ever used.

### Screenshots

> Add screenshots here after your first deploy: dashboard, plan expenses, add-expense form, group balances, public share page.

---

## 4. Scripts

| Command | What it does |
|---|---|
| `npm run dev` | local dev server |
| `npm run build` / `npm start` | production build / serve |
| `npm run lint` · `npm run typecheck` | ESLint · `tsc --noEmit` |
| `npm test` | vitest unit suite (48 tests, domain layer) |
| `npm run test:e2e` | Playwright specs (need `E2E_BASE_URL` and a seeded project) |
| `npm run seed` | idempotent demo data |
| `npm run create-admin` | promote `ADMIN_BOOTSTRAP_EMAIL` to super admin |
| `npm run backfill` | expire stale invites, audit share-sum invariants |

## 5. Repo layout

```
app/                 routes: (auth) (app) (admin) (public) + api
components/          ui primitives, domain components, admin charts
lib/
  domain/            money, splits, balances, simplify  ← the tested core
  actions/           server actions per domain
  validation/        zod schemas per entity
  supabase/          server / admin / browser clients + middleware session
  auth/              session, guards, rbac
  db/                typed queries + ledger builder
supabase/migrations/ 0001 → 0006
scripts/             seed, create-admin, backfill
tests/               unit (vitest), e2e (playwright)
```

## 6. Licence

Private project — no licence file included. Do not deploy someone else's Supabase keys.
