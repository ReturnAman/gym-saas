# Deployment Runbook — Gym SaaS staging (Railway)

**Scope:** staging only. There is no production deployment. Nothing in
this file provisions, restarts, upgrades, or pays for anything; each
step that needs the owner is marked as such.

**Deploy target (recorded state):** Railway project
`gym-saas-staging`, branch `integration/apitxt-member-otp`,
18 Prisma migrations, Railway PostgreSQL database, synthetic data
only. The goal record states the staged web service is configured
but blocked until the Clerk keys are added, after which the first
deployment can be attempted.

**Integration state (2026-12-04):** the deploy branch is currently
at its Phase 3 tip (commit `a4ada67`, launch-readiness sprint
`efcf025` + Phase 3, both unpushed). The Phase 14C UI chain
(Slices 1–4) is committed separately on
`integration/phase14c-slice4-member-experience` (tip: the Slice 4
commit `feat(ui): complete member experience`, short hash `0c00b8f`)
and has **not** yet been merged into the deploy branch. Deploy the
tip of `integration/apitxt-member-otp` **after** that chain is merged
into it — the merge is a fast-forward (the deploy-branch tip is an
ancestor of the Slice 4 commit), so it cannot conflict. Do not deploy
a commit hash copied from this runbook: the tip moves with every new
commit (including documentation commits), so identify the intended
commit as the tip of the deploy branch after the merge, and verify
before deploying that its ancestry includes the four Phase 14C
commits (`git log --oneline` shows the Slice 4 commit at or below
the tip). The short hashes above are anchors for that check, not
the deploy target.

---

## 1. What the repository actually contains

- **No `railway.json`, no `nixpacks.toml`.** Railway therefore uses
  its Nixpacks Node defaults: install locked dependencies, run the
  `build` script if present, start with `npm start`. Verify in the
  Railway dashboard that the detected build command is
  `prisma generate && next build` (from `package.json`) and the start
  command is `next start`. If Railway detects anything else, set the
  commands explicitly in the service settings — do not add a
  `railway.json` without recording why.
- **`Procfile` is Heroku-shaped and only half-applies on Railway.**
  `web: npm start` is usable as a start command, but the `release:`
  line (`npx prisma migrate deploy`) is Heroku-only: **Railway does
  not run it.** Migrations must be a Railway **pre-deploy command**
  (`npx prisma migrate deploy`) on the web service, or run manually
  against the staging database before the deploy is promoted.
  Deploying without running migrations leaves the app booting with no
  tables: `/api/ready` returns 503 and every database-backed page
  fails.
- **Node:** `package.json` engines `>=22.12.0 <23`. CI uses Node 20;
  local verification here used Node 24 (outside the engines range —
  do not treat local Node 24 results as the deploy runtime).
- **Build script:** `prisma generate && next build`. `prisma` is in
  production dependencies so `prisma migrate deploy` works at deploy
  time.

## 2. Environment variables (staging)

From `.env.example` — placeholders only, never commit real values.
Set these in the Railway service variables, not in the repository.

| Variable | Required for staging? | Notes |
|---|---|---|
| `DATABASE_URL` | Yes | Railway PostgreSQL connection string. Supplied by Railway when the database is attached; verify it points at the **staging** database, never production. |
| `APP_URL` | Yes | Public staging URL (e.g. the `*.up.railway.app` domain). The gym QR code is built from this value — a wrong `APP_URL` prints QR codes that open the wrong address. |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Yes — **owner action, blocking** | Clerk **development** instance pair for staging. No production Clerk instance exists. Without these keys, auth routes fail (locally they return 500). |
| `CLERK_SECRET_KEY` | Yes — **owner action, blocking** | Same instance as the publishable key. |
| `APITXT_API_KEY` | Only for member-OTP testing | Server-side only. The app starts without it; member OTP returns a safe "unavailable" response. Do not add funds or send a real SMS without the owner's separate authorization. |
| `MEMBER_OTP_HMAC_SECRET` | Only for member-OTP testing | ≥32 bytes of secret material, independent of the Clerk secret. Generate with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. |
| `RATE_LIMIT_HASH_SECRET` | Recommended | Required in `RATE_LIMIT_IP_MODE=enforce`; optional in the default `shadow` mode. ≥32 bytes, generated the same way. |
| `RATE_LIMIT_IP_MODE` | No (defaults to `shadow`) | Leave at `shadow` on staging until the 60-requests/IP/hour candidate ceiling is validated against shadow observations. |
| `PLATFORM_ADMIN_CLERK_USER_IDS` | Yes, before `/platform-admin` is used | Comma-separated stable Clerk user IDs. Missing/empty fails closed: nobody is a platform admin. |
| `DB_POOL_MAX`, `DB_POOL_CONNECTION_TIMEOUT_MS`, `DB_POOL_IDLE_TIMEOUT_MS`, `DB_STATEMENT_TIMEOUT_MS` | No | Defaults are 8 / 5000 / 30000 / 15000 (ms). Sized for a 20-connection allowance (web 8 + migrations ~2 + operations ~2). Invalid values fail startup. |
| `SENTRY_DSN` | No | **Read by no code.** Setting it does nothing today; error tracking is an unselected, unpaid item (ADR 007 still Proposed). |

## 3. First-deploy sequence

1. Integrate the Phase 14C UI chain first: merge
   `integration/phase14c-slice4-member-experience` into
   `integration/apitxt-member-otp` (a fast-forward — the
   deploy-branch tip is an ancestor of the Slice 4 commit) and push
   the deploy branch. Verify the tip's ancestry includes the four
   Phase 14C commits before deploying; do not deploy a hash from
   this runbook (see the integration state above).
2. Confirm the Railway PostgreSQL service exists and is healthy in
   the dashboard (owner action — no login is performed by this
   runbook's author).
3. Set the variables in §2. Confirm `DATABASE_URL` is the staging
   database.
4. Take a pre-migration backup of the staging database before
   anything migrates it: `pg_dump --format=custom --no-owner` per
   `docs/backup-restore-runbook.md` §1 — before **every**
   `migrate deploy`, not just the first. The hosted staging
   database's current applied migration state is unverified — no
   `prisma migrate status` output exists for it in this repository,
   and the smoke-test `/api/ready` 200 does not prove any migration
   was applied (it runs only `SELECT 1`, which touches no table).
   Before the first migrate, run `npx prisma migrate status`
   against the staging `DATABASE_URL` (read-only; see
   `docs/backup-restore-runbook.md` §3) to learn exactly which
   migrations are pending, and take a pre-migration backup
   (`pg_dump --format=custom --no-owner`,
   `docs/backup-restore-runbook.md` §1). The first migrate applies
   whatever is pending at once, and there are no down migrations:
   a dump taken now is the only rollback for a bad migration
   (see §6).
5. Set the service pre-deploy command to `npx prisma migrate deploy`.
6. Deploy the tip of `integration/apitxt-member-otp`.
7. Watch the build log: `prisma generate` must run, then `next build`
   must exit 0. A build failure is a code problem, not a reason to
   retry blindly — read the failing step first.
8. Watch the pre-deploy log: `prisma migrate deploy` must report all
   18 migrations applied (or "No pending migrations"). See
   `docs/backup-restore-runbook.md` §3 if it fails.
9. Run the smoke tests in §5. The deploy is not done until they pass.

## 4. Health and readiness endpoints (verified in code)

- `GET /api/health` — **liveness only.** Returns
  `{ "service": "gym-saas", "status": "ok" }` with HTTP 200 whenever
  the process serves traffic. It does **not** touch the database.
  Use this as the Railway healthcheck path: a database outage must
  not restart an otherwise healthy process.
- `GET /api/ready` — **readiness.** Runs one `SELECT 1` on the pooled
  client. HTTP 200 `{ "service": "gym-saas", "status": "ready" }`
  when the database answers; HTTP 503 with the shared generic
  `DATABASE_UNAVAILABLE` body otherwise (raw driver errors are
  logged, never returned). Use this for deploy smoke tests and
  external uptime checks, not as the restart healthcheck.
- Both routes return an `x-request-id` correlation ID (an untrusted
  incoming value is rejected and replaced). Failures are logged once,
  as single-line JSON, at the response boundary (H3 structured
  logging); the log line carries event/boundary/request-id only —
  never error messages, OTPs, tokens, or member data.

## 5. Smoke tests (run after every deploy)

Replace `STAGING_URL` with the actual service domain. Every command
must return the stated status; anything else is a failed deploy.

```sh
STAGING_URL="https://<staging-domain>"
curl -s -o /dev/null -w "health: %{http_code}\n" "$STAGING_URL/api/health"        # expect 200
curl -s -o /dev/null -w "ready: %{http_code}\n" "$STAGING_URL/api/ready"          # expect 200
curl -s -o /dev/null -w "home: %{http_code}\n" "$STAGING_URL/"                    # expect 200
curl -s -o /dev/null -w "sign-in: %{http_code}\n" "$STAGING_URL/sign-in"          # expect 200 (only with Clerk keys set)
curl -s "$STAGING_URL/api/ready"                                                   # expect {"service":"gym-saas","status":"ready"}
```

Then, with Clerk keys configured, sign in as the owner fixture and
open `/app/org` (dashboard), `/app/org/members`, and
`/app/subscription`. Member OTP must **not** be tested with a real SMS
until the owner authorizes the one live delivery test.

## 6. Rollback

- **Application:** redeploy the previous known-good commit in the
  Railway dashboard (Deployments → select the earlier deployment →
  Redeploy). No command-line deploy, no force-push.
- **Database:** there are **no down migrations**. All 18 migrations
  are additive (expand-only), so rolling the code back does not roll
  the schema back, and an older build running against a newer schema
  is the expected, supported direction for additive changes. If a
  migration itself is bad, do not hand-edit the schema: restore from
  the pre-migration dump per `docs/backup-restore-runbook.md` §3.
- **After a rollback:** re-run the §5 smoke tests and confirm
  `/api/ready` is 200 before calling the rollback done.

## 7. Railway status discrepancy — what the evidence establishes

Two observations are on record and they conflict on the surface:

- **(a)** External smoke tests reported HTTP 200 for `/api/ready`,
  `/api/health`, `/`, and `/sign-in`.
- **(b)** A later Railway control-plane check reported the staging
  web service offline with no active deployment.

What (a) proves, if the smoke test really hit the staging service:
`/api/ready` returning 200 requires a live app process **and** a
reachable database answering `SELECT 1`. `/api/health`, `/`, and
`/sign-in` returning 200 prove much less on their own — `/api/health`
never touches the database. What (a) does **not** prove: which
deployment, commit, project, or environment was hit, or that the
service stayed up afterwards.

What (b) proves: at the time of that check, the control plane saw no
active deployment for the service it inspected. What it does **not**
prove: why — the check cannot distinguish a deployment that crashed
after the smoke test, a service stopped or deleted afterwards, trial
credits exhausted, a check against the wrong project/environment/
service, or a service that was never deployed and a smoke test that
hit a different URL.

**Conclusion: unresolved from the evidence available in this
repository.** The goal directory for the staging launch
(`~/workspace/goals/gym-saas-railway-staging-launch-gym-saas-staging/`)
contains only `GOAL.md` — no deployment log, domain, service ID, or
dashboard export — and the repository contains no Railway service
identifiers, no domain, and no deployment history. Both observations
can be true at different times (up during the smoke test, down
later). No Railway login, restart, or redeploy was performed while
writing this runbook.

**Exact checks that settle it (owner action, Railway dashboard):**

1. Open the `gym-saas-staging` project → web service → Deployments.
   Is there a deployment at all, and what commit, status, and time
   does the latest one show?
2. Note the service domain shown in the dashboard. Is it the exact
   URL the smoke tests used? If the smoke test URL differs, (a) did
   not test this service.
3. Open the latest deployment's build and runtime logs. Does the log
   show a successful build, a crash loop, an out-of-memory kill, or a
   missing-environment-variable error?
4. Check the PostgreSQL service status and whether the web service
   still has its variables (especially `DATABASE_URL` and the Clerk
   keys — the goal record says Clerk keys were the blocker).
5. Check usage/credits: was the service stopped because trial credits
   ran out?
6. Record the answers (deployment ID, commit, domain, log tail) in
   the goal directory before the next deploy attempt, so the next
   discrepancy can be traced instead of re-argued.

## 8. PWA status (for the deploy checklist)

- `public/manifest.webmanifest` exists (name `gym-saas`, standalone,
  theme/background `#050505`); `src/app/layout.tsx` links it, sets
  `themeColor #050505`, and declares `appleWebApp.capable`.
- The 192px and 512px PNG icons now exist (Phase 14C Slice 2):
  `public/icons/icon-192.png` (6,334 bytes) and
  `public/icons/icon-512.png` (16,864 bytes), self-owned and
  rasterized from the app's own `icon.svg` (black canvas, lime tile,
  dark G, maskable-safe). The manifest lists them as `any` (192 and
  512) and `maskable` (512), and the root layout sets the Apple
  touch icon to the 192px PNG. The placeholder `public/icon.svg`
  remains as the SVG fallback.
- **Installability is still not claimed as verified end to end.**
  The icons and manifest are in place, but no live install test has
  been run against staging, so do not claim the app is installable
  until one confirms it.
- **No service worker exists.** Nothing is cached offline and no
  offline behaviour is implemented. Offline writes are **not**
  supported: payment confirmation, payment claims, membership
  renewal, role changes, and attendance all require connectivity
  (docs/08-PWA.md §29–32). Do not add a service worker without a
  caching review — authenticated/tenant-scoped responses must never
  be cached in a way that survives logout and exposes one user's data
  to the next user of the same device.

## 9. What is deliberately not configured

- No paid monitoring or error tracking (`SENTRY_DSN` unread by code).
- No log shipping or alerting beyond Railway's own log view and the
  H3 JSON failure logs.
- No automated backups — see `docs/backup-restore-runbook.md`.
- No custom domain. Branding/product name is still TBD; do not buy
  or configure a domain until the owner decides.
- No production environment of any kind.
