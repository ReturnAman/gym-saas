# Backup and Restore Runbook — Gym SaaS

**Scope:** staging PostgreSQL (Railway) and disposable local
databases. There is no production database. Nothing in this file has
been executed against a live hosted database — the procedures below
are written from the repository's actual tooling (`pg_dump` /
`pg_restore`, Prisma migrate commands, the upgrade-test runner) and
are marked where they still need a first live drill.

**Current state (honest):** no backup schedule exists, no restore has
been tested, and Railway's managed backup / point-in-time recovery
(PITR) plan-gating is **unverified** (ADR 004). Until the owner
checks the Railway dashboard, `pg_dump` is the only backup method
this runbook can describe — do not assume Railway is keeping backups
for you.

---

## 1. What must be backed up

The whole PostgreSQL database. Everything business-critical lives
there; there is no other data store:

- Organizations, organization memberships, users
- Members, memberships, payments, payment reversals, payment claims
- Attendance sessions, member join requests
- Member OTP challenges, member sessions, rate-limit buckets
- SaaS subscriptions, trial claims, SaaS subscription payments,
  SaaS offer requests
- Audit logs (`audit_logs`) — the durable record of sensitive changes

There are no user-uploaded files to back up. The application holds no
local state (DB-backed sessions, external Clerk auth), so the
database dump plus the deployed Git commit fully describe a restorable
system.

## 2. Taking a backup (staging, no paid service)

Prerequisites: `pg_dump`/`pg_restore` (PostgreSQL 16 client tools)
on the machine running the backup, and the staging `DATABASE_URL`.
Prefer running from the Railway environment so the database's
internal hostname is reachable; if the database has a public
endpoint, a local run works too. Never print `DATABASE_URL`.

```sh
# 1. Take a pre-migration / pre-deploy dump (do this BEFORE every migrate deploy).
STAMP=$(date +%Y%m%d-%H%M)
pg_dump --format=custom --no-owner --dbname="$DATABASE_URL" \
  -f "gymsaas-staging-$STAMP.dump"

# 2. Verify the dump is readable and list its contents.
pg_restore --list "gymsaas-staging-$STAMP.dump" | head -20

# 3. Record what was backed up: commit, migration count, size.
git -C ~/workspace/gym-saas-repo rev-parse --short HEAD
ls -la "gymsaas-staging-$STAMP.dump"
```

- **Format:** custom (`--format=custom`) — compressed, restorable
  with `pg_restore`, and restorable into a fresh database without
  replaying the original connection settings.
- **`--no-owner`:** the dump must restore under a different database
  owner (local/disposable DBs, a fresh Railway database) without
  requiring the original role.
- **Frequency until a managed option is confirmed:** before every
  migration/deploy, and at least once before any manual data fix.
  There is no scheduler in the application (no cron, no background
  jobs), so this is a manual step for now — record it in the deploy
  checklist, not in code.
- **Retention:** keep the last 7 dumps plus the dump taken before
  each migration. Store the copy off the Railway project (a local
  encrypted volume or the owner's chosen storage). A backup that
  lives only on the same host as the database is not a backup.
- **Do not copy staging data to a personal machine** once real pilot
  data exists: restore drills use synthetic data, or a minimized,
  de-identified copy with the owner's explicit approval.

## 3. Restoring — disaster and migration recovery

### 3a. Restore into a disposable database (the drill — do this first)

```sh
# 1. Create a fresh, empty target. The name must be disposable.
createdb gymsaas_restore_check

# 2. Restore the dump into it.
pg_restore --no-owner --dbname="postgresql://user:pass@localhost:5432/gymsaas_restore_check" \
  gymsaas-staging-<STAMP>.dump

# 3. Spot-check row counts against the live database (same queries, both sides).
psql "$DATABASE_URL" -c "SELECT count(*) FROM organizations;"
psql "postgresql://user:pass@localhost:5432/gymsaas_restore_check" -c "SELECT count(*) FROM organizations;"

# 4. Confirm the migration history restored intact.
psql "postgresql://user:pass@localhost:5432/gymsaas_restore_check" \
  -c "SELECT migration_name, finished_at FROM _prisma_migrations ORDER BY started_at;"

# 5. Drop the check database when done.
dropdb gymsaas_restore_check
```

A restore drill is only "passed" when steps 2–4 all succeed and the
migration history lists all 18 migrations. Run this drill once
against the staging dump before any real pilot data exists, and
repeat it after any restore-procedure change.

### 3b. Recovering the staging database itself

1. **Stop the web service first** (Railway dashboard — owner action)
   so no writes land mid-restore.
2. Take a dump of the **current** (broken) database first, if it is
   reachable — a bad restore destroys the only copy of the current
   state.
3. Restore the last known-good dump into a **fresh** Railway
   PostgreSQL service (or drop and recreate the database in place
   only if the owner explicitly approves the destructive step).
4. Point the web service's `DATABASE_URL` at the restored database.
5. Run `npx prisma migrate deploy` — it should report "No pending
   migrations" against a dump that already contains the schema. If
   it reports pending migrations, the dump predates the current
   schema: stop and check the dump's stamp against the deployed
   commit before proceeding.
6. Run the smoke tests in `docs/deployment-runbook.md` §5, including
   `/api/ready` returning 200.

## 4. Migration failure recovery

`prisma migrate deploy` is the only migration command used on a
shared database (`prisma migrate dev` is local-only). If it fails:

1. Read the full error first. The common causes are: a migration
   already partially applied, a lock held by a concurrent migrate,
   or a constraint violated by existing data.
2. Check status without changing anything:
   `npx prisma migrate status` (against the staging `DATABASE_URL`).
3. Inspect `_prisma_migrations` for the failed row (`finished_at`
   null, `logs` column) to see exactly which migration failed.
4. **If the migration never started** (no partial DDL): fix the
   cause (usually data or a lock) and re-run `prisma migrate deploy`.
5. **If the migration failed midway:** do **not** re-run it blindly
   and do **not** hand-edit the schema to "make it match". Restore
   the pre-migration dump from §2 into a fresh database (see §3b),
   or, only if the owner approves and the failure is understood,
   mark the migration rolled back with
   `npx prisma migrate resolve --rolled-back <migration-name>` and
   then re-deploy. The dump-restore path is the safe default.
6. Never edit a migration file that has already been applied to any
   shared database. A correction is a new migration.
7. The repository's upgrade-path test
   (`scripts/run-upgrade-test.mjs`, used by CI's db-upgrade job)
   verifies seeded rows survive a migration upgrade on a disposable
   database — it is a CI safety net, not a substitute for the
   pre-migration dump.

## 5. What remains unverified (owner checks)

- Whether the current Railway plan includes managed backups or PITR,
  and the retention window if it does (ADR 004 records this as
  unverified; Railway's ~4-week recovery window is documented as a
  fallback claim, not a verified fact for this project).
- The first live `pg_dump` against the Railway staging database and
  the first restore drill (§3a) — both still to be run once the
  staging database exists and is reachable.
- Any restore against a database holding real pilot data — not
  attempted, and not to be attempted without the owner's approval.
