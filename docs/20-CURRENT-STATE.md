# 20 — CURRENT STATE

**Project:** gym-saas
**Version:** 0.9 (draft — pending owner approval)
**Status:** Core feature set implemented on branch `integration/apitxt-member-otp` (PR #9 open, unmerged); Phase 14C UI (Slices 1–4) committed on `integration/phase14c-slice4-member-experience` (§4.16); not deployed and not ready for public launch.
**Last Updated:** 2026-12-04 (Phase 14C Slice 6 documentation refresh; sprint + Phase 3 committed, UI chain committed)
**Baseline:** branch `integration/apitxt-member-otp` @ `a4ada67` (launch-readiness sprint `efcf025` + Phase 3 `a4ada67`, both committed 2026-11-27, unpushed) plus the Phase 14C UI chain on `integration/phase14c-slice4-member-experience` @ `0c00b8f` (Slices 1–4, §4.16, unpushed, not yet merged into the deploy branch)
**Latest local validation:** 2026-11-30, Phase 14C combined chain — unit 1108 passed / 159 skipped, lint 0 errors (1 pre-existing k6 warning), typecheck exit 0, production build exit 0 with placeholder Clerk keys, responsive preview at 390px/1280px (see §6). The DB suite (`test:db` 203/203, 18 migrations) was last run on the sprint tree (2026-11-27) and was not rerun on the UI chain, which makes no database change. No CI run covers the sprint, Phase 3, or UI chain yet; nothing is pushed, merged, or deployed.

> Revision note (2026-12-04, Phase 14C Slice 6): this revision records
> that the launch-readiness sprint is now committed (`efcf025`,
> 2026-11-27) and Phase 3 is committed (`a4ada67`, 2026-11-27), both
> on `integration/apitxt-member-otp` and unpushed; and that the
> Phase 14C UI chain (Slices 1–4) is committed on
> `integration/phase14c-slice4-member-experience` (§4.16), unpushed
> and not yet merged into the deploy branch. Status words used below:
> **Implemented** = code exists on the branch; **Test verified** =
> covered by a passing automated test as recorded in §6; **Staging
> verified** = exercised against Railway staging (nothing in this
> document is staging verified); **Requires real provider
> verification** = the code path needs a live external service;
> **Requires paid service** = needs a purchase/upgrade; **Blocked** =
> cannot proceed without an owner decision or an external action.
> Nothing here claims a deployment, backup, or provider integration
> that has not actually been exercised.

> This revision records the migration upgrade-path test
> (Phase B, commit `49e4959`): CI now also upgrades a seeded
> database from the pinned previous release (10 migrations) to
> HEAD (12 migrations), closing the gap §8 recorded from the
> 2026-10-14 audit. Backups, restore testing, and deployment
> are unchanged — Phase B verifies migration upgrades only.
> A note added 2026-10-21 records payment reversals (§4.10):
> feature commit `ca43dc3` and documentation commit
> `a8f5a2c` are pushed to GitHub `main`. CI run
> `39649256109` on `a8f5a2c` completed successfully,
> including the build, database tests, database-upgrade, and
> authenticated e2e jobs. The baseline above describes the
> earlier baseline-specific evidence; §6 records the new CI run.
> Status words used below:
> **Completed** = implemented, tested, and merged to `main`;
> **Unverified** = code exists but the external integration has never
> run live; **Not started** = no implementation exists. Nothing in
> this document claims a deployment, backup, or provider integration
> that has not actually been exercised.

---

# 1. Purpose

This document records the current implementation and decision state
of the gym-saas project. It is the operational snapshot of the
repository: what has been decided, what has been implemented, what
remains open, and what must not change without approval. It is not a
replacement for the detailed architecture, security, product,
database, or API documents.

# 2. Product principles (unchanged, still governing)

- Gym member payments are paid **directly to the gym**. The SaaS does
  not hold or transfer gym membership money.
- A **payment claim is not a confirmed payment**. A member-reported
  payment counts only after owner/staff verification creates a ledger
  payment. Future payment gateways must plug into the same ledger.
- No Razorpay (or any gateway) in V1. Payment reference is optional
  for every method.
- A recorded payment **never renews, extends, or reprices** a
  membership; payment and renewal are separate domains.
- The permanent gym QR **identifies the gym only**; it does not
  authenticate anyone and does not prove physical presence
  (ADR 022). The phone number is discovery only; the OTP proves
  control of the phone. The system never reveals whether an arbitrary
  phone number belongs to a gym.
- Clerk authenticates owners/staff; member authentication is a
  separate SMS-OTP path (APITxT delivery; OTP generation and
  verification are application-owned) that never reads Clerk state
  (two-hats rule, ADR 021).

# 3. Architecture and security baseline

- Next.js + TypeScript modular monolith; PostgreSQL + Prisma;
  application-owned authorization with roles
  OWNER / ADMIN / STAFF / TRAINER / MEMBER.
- Every tenant-scoped read and write is pinned to an organization
  resolved server-side from the authenticated actor; client-supplied
  tenant/member identifiers are never trusted.
- Money-writing and staff mutations revalidate the actor inside the
  transaction (earliest organization-membership row locked
  `FOR UPDATE`, role re-derived from the locked row) — the pattern is
  uniform across staff management, payment recording, and claim
  verification, and is proven by genuine revocation-race tests
  against real PostgreSQL.
- Financial and staff events are audited (payments, payment claims,
  staff changes, manual attendance).
- Balances are always derived (sum of confirmed payments against the
  latest membership; outstanding floored at ₹0), never stored.
- Payment writes are idempotent: a client-generated token, bound to
  organization and operation and enforced by a database unique
  constraint, ensures one intentional recording or claim
  confirmation creates at most one payment (§4.8).

# 4. What is implemented and merged to GitHub main

## 4.1 Foundation, owner auth, onboarding
Clerk authentication foundation, organization-owner onboarding, gym
profile settings. CI uses a dedicated throwaway Clerk development
instance ("Gym SaaS CI"); no production Clerk instance exists yet.

## 4.2 Member management
Staff-managed member records with memberships (plan, fee, dates),
derived membership and payment status, member list and detail pages.

## 4.3 Payments V1 (ledger)
Staff-recorded confirmed payments against the latest membership:
partial payments allowed, overpayment allowed, outstanding derived
and floored at ₹0, every recording audited. There is no separate
charge model — the membership fee is the amount due.

## 4.4 Member OTP, sessions, and linking — code complete, delivery UNVERIFIED
APITxT SMS delivery with application-owned OTP generation and
verification (only a keyed HMAC digest of each code is stored;
verification is a local constant-time comparison — there is no
provider verification call), with DB-backed rate limiting
(30-second resend cooldown, 5/phone/hour, 100/org/hour, 5-minute
challenge TTL, 5 attempts then locked), anti-enumeration responses,
phone-backed member sessions (SHA-256 token hash only, 30-day
absolute / 7-day idle expiry), and atomic candidate linking. OTP
issuance is intent-aware: the default (`link`) eligibility rule
described here is unchanged, and an explicit `join` intent issues
real challenges to phones with no member record, for the
join-request flow in §4.9.
**Unverified:** the live APITxT delivery path has never been
exercised — neither the APITxT API key nor the OTP HMAC secret has
been provisioned and no live OTP round-trip has been performed.
The APITxT account's default SMS OTP configuration also still
needs to be set up for the owner's selected no-DLT route;
regulatory compliance has not been independently established.
The OTP endpoints return a safe "unavailable" response when
unconfigured.

**Phase M3a rate-limiting hardening (implemented 2026-11-06,
included in PR #9 on `integration/apitxt-member-otp`).** A per-IP dimension now
complements the per-phone/per-org limits: OTP requests are counted
in a database-backed fixed-window bucket store
(`rate_limit_buckets`; keys are HMAC hashes of the
platform-observed client IP — raw addresses are never stored or
logged — and increments are atomic upserts, so counts are shared
across replicas). `RATE_LIMIT_IP_MODE` is `off`/`shadow`/`enforce`
and defaults to **shadow**: exceedances of the candidate ceiling
(60 requests/IP/hour across all gyms) are counted and logged but
never block. Enforce mode folds a block into the same synthetic
response as every other non-issuance. The 60/hour value is a
candidate, NOT production-calibrated — it must be validated
against shadow observations on staging (including confirmation
that Railway's forwarded-header behavior matches the
single-trusted-proxy assumption in `client-ip.ts`) before
enforcement is enabled. Issuance is also serialized per
(organization, phone) by an advisory lock across
check → send → insert (one transaction; Prisma's 5s default
timeout is raised to 20s explicitly because the transaction spans
the provider's 10s send cap), and verification attempts are
counted by an atomic conditional increment — concurrent requests
can no longer multiply SMS sends or exceed the attempt budget.
Observation without an admin UI: accepted-send volume is the
count of challenge rows (for example per day); note carefully
that accepted sends are NOT delivered messages and NOT charged
wallet amounts — delivery and charging depend on the provider,
for which APITxT support quoted ₹0.30 per OTP and stated that
failed deliveries are refunded. Actual account-level wallet debits
and refunds have not yet been checked through a live delivery test,
so challenge counts must never be reported as rupee spend. No hard
global OTP cap exists by design (it would be a platform-wide
denial-of-service switch). M3b (organization-creation cap,
readiness cache, staff-lookup throttle) is not implemented.

**Phase M3a.1 bucket retention (implemented 2026-11-06,
included in PR #9 on `integration/apitxt-member-otp`).** `rate_limit_buckets` rows are retained for
**seven days** — this is the bucket retention period only;
`member_otp_challenges` have their own lifecycle and are never
touched by bucket cleanup. The project has no scheduler, so
cleanup is opportunistic: it rides along with OTP requests, at
most one attempt per hour per process, coordinated across
replicas by a PostgreSQL advisory try-lock (at most one cleaner
at a time; finding the lock held is a normal skip, not an error).
Each run deletes only windows older than the hour-aligned
seven-day cutoff, in batches of 1,000 rows, at most 5 batches
per run — the current window, the only one enforcement reads,
is never deleted, so cleanup cannot weaken an active limit.
Cleanup failures are logged and swallowed: OTP issuance is
unaffected, and cleanup is never a prerequisite for recording a
bucket. Cleanup lag is observable from the oldest retained
bucket (`SELECT min(window_start) FROM rate_limit_buckets`, or
`getOldestRateLimitBucketStart()`). No additional index was
added: the primary key cannot range-scan `window_start`, but on
a seeded 120,000-row table (~69,000 expired, roughly 100× the
pilot's expected working set) one 1,000-row batch took ~79 ms,
and hourly runs keep the table near its seven-day working set.
Revisit an index on `(kind, window_start)` if the table
approaches ~1M rows or a batch scan sustains over ~250 ms.

**Launch-readiness sprint fixes (2026-11-27, committed as `efcf025`,
test verified in §6):** (1) join-intent OTP previously sent a charged SMS for a
nonexistent gym and then failed with an unclassified Prisma error
(500): the join path now checks the organization exists before
issuance and returns the same synthetic `{challengeId}` for a missing
gym; the link path is unchanged (the member row proves the gym
exists). (2) `member_otp_challenges` rows were never deleted —
unbounded growth; `cleanupExpiredOtpChallenges()` now deletes rows
older than 7 days in bounded batches of 1,000 (max 5 batches/run),
opportunistically on OTP requests with an hourly per-process guard,
never throwing; safe by age alone (PENDING past the 5-minute TTL,
VERIFIED past the 5-minute consume window, terminal states final,
rate-limit reads look back 1 hour only). (3) Two missing indexes,
proven by query patterns: `(organization_id, created_at)` for the
per-gym hourly issuance count and `(created_at)` for the cleanup
delete — migration `20261127120000_add_member_otp_challenge_indexes`
(additive only). (4) `docs/otp-apitxt-activation.md` documents the
exact final activation procedure (env vars, dashboard pre-checks,
one authorized test SMS, delivery/app verification, safe disable by
removing `APITXT_API_KEY`). Open: expired `member_sessions` rows
accumulate (revoked on access only; no cleanup yet — needs the same
retention decision, not assumed); the verify path has no per-IP
throttle (5 attempts/challenge × 5 challenges/phone/hour = 25
guesses/hour/phone against a 6-digit code, judged adequate).

## 4.5 Attendance (Slices 1 + 2)
Manual staff check-in/check-out with one-open-session enforcement,
expired-membership warning with server-driven confirmation, and
no-membership blocking; member self-check-in via the gym QR (expired
memberships blocked at self-check-in), sign-in UI, attendance
history, printable QR poster, and an in-app QR scanner. "Today" is
the Asia/Kolkata day. TRAINER may check members in; check-out remains
OWNER/ADMIN/STAFF.
**Unverified:** camera/scanner behavior has never been tested on a
physical iPhone or Android device; it rests on documented
WebKit/Chromium behavior only.

## 4.6 Staff management
Existing-account-first model (a person signs in with Clerk first;
staff never create accounts or send invitations): OWNER grants
ADMIN/STAFF/TRAINER, ADMIN grants STAFF/TRAINER, OWNER can never be
assigned or removed through this flow, no self-change/self-removal,
and at least one OWNER always remains (enforced transactionally).
Email lookup uses the Clerk Backend API with exact verified-email
matching; the local `User` record stores no email. UI at
`/app/org/staff`.

## 4.7 Payment claims (C1 service + C2 member surface + C3 staff review)
- **C1 (service, merged 2026-10-11):** `PaymentClaim` lifecycle
  PENDING → CONFIRMED / REJECTED; exact-duplicate pending claims
  blocked by a partial unique index; at most 3 pending claims per
  membership (enforced by locking the membership row); confirmation
  is one transaction — conditional state transition, exactly one
  linked ledger payment for the amount actually received (which may
  differ from, and exceed, the claimed amount), and both
  `PAYMENT_CLAIM_CONFIRMED` and `PAYMENT_CONFIRMED` audit events.
  Claims never enter balance derivation.
- **C2 (member surface, commit `49d1a4f8`):**
  `POST /api/member-payments/claims` (identity only from the member
  session; body identity fields ignored) and `/member/payments`,
  where a member sees their latest membership, derived balance, and
  their own claims in plain language — pending claims are labelled as
  not counting as paid yet.
- **C3-S1 (staff reads, commit `2d12e8f3`):** review-queue and
  per-member claim-history reads with server-side role enforcement
  (OWNER/ADMIN/STAFF) and org pinning.
- **C3-S2 (staff queue UI, commit `548e60b3`):**
  `/app/org/payment-claims` — confirm with an editable
  "amount actually received" (defaults to the claimed amount) or
  two-step reject. Server actions take the actor only from the
  authenticated session; cache revalidation uses only fixed,
  trusted paths (no client-submitted identifier can influence it —
  regression-tested).
- **C3-S3 (member-detail history, commit `57796bd1`):** read-only
  claim history on `/app/org/members/[id]`, shown only to roles that
  may verify claims; foreign/nonexistent members still return the
  indistinguishable not-found behavior.

## 4.8 Operational hardening (H1–H4, commits `d190503` + `a046fcb`)
- **H1 — Database pool configuration:** the Prisma PostgreSQL
  adapter is built from explicit, validated settings instead of
  driver defaults: pool max **8 connections**, 5-second
  pool-acquisition timeout, 30-second idle timeout, 15-second
  server-side statement timeout. Optional environment overrides
  (`DB_POOL_MAX`, `DB_POOL_CONNECTION_TIMEOUT_MS`,
  `DB_POOL_IDLE_TIMEOUT_MS`, `DB_STATEMENT_TIMEOUT_MS`) fail startup
  when invalid. Sized for a small database connection budget
  (web 8 + migrations ~2 + operations ~2 within a 20-connection
  allowance).
- **H2 — Safe database-failure handling:** Prisma/pg failures are
  classified (connection loss / pool timeout / statement timeout)
  and mapped to safe responses: API routes return
  `503 DATABASE_UNAVAILABLE` without leaking internals, and server
  actions show a temporary-unavailable message. Payment paths treat
  a lost connection as *ambiguous* — staff are told to check the
  member's payment history and balance before recording again, and
  writes are never retried blindly. Business errors are never
  relabelled as database failures.
- **H4 — Payment idempotency:** `recordPayment` and claim
  confirmation accept a client-minted token (one per form mount),
  stored on the payment and protected by a unique constraint on
  `(organization_id, idempotency_key)`. Replaying a token with the
  same payload returns the original payment with no new payment or
  audit; replaying it with a different payload is rejected;
  cross-operation reuse (a direct-payment token in a claim
  confirmation, or vice versa) is rejected; a fresh token permits a
  genuinely separate payment of the same amount. Behavior without a
  token is unchanged.
- **H3 — Structured logging and correlation IDs:** server-only
  modules emit one single-line JSON record per failure at response
  boundaries only (API routes and the three central server-action
  translators), with the event, boundary, and a validated
  `x-request-id` correlation ID (untrusted values are rejected and
  replaced). Redaction is by construction: error messages are never
  logged and only allowlisted fields are emitted; the logging
  helpers are non-throwing even for hostile error objects, so
  logging can never mask the original error. Audit events remain a
  separate system. Known limit: member create/update, attendance,
  settings, and onboarding actions have no shared error translator,
  so their failures are not yet logged (§8).

## 4.9 Member join requests and staff decisions (Slices 1 + 2, commits `5f5aedf`, `e8122b1`, `1cc6b88`)

A person who opens a gym's invitation link/QR can now ask to join
that gym before any member record exists:

- **Submission** (`POST /api/member-auth/join-request`, service
  `src/lib/server/member-join-requests.ts`): after OTP verification,
  the person submits name, requested plan, proposed fee, and
  proposed start date — all required and validated with the shared
  member-input validators *before* the verified challenge is
  claimed, so a form error never consumes the challenge. Submission
  is a single transaction: atomic challenge claim (the identical
  conditional update linking uses), resolution of the phone-backed
  `User`, the request row, and a `MEMBER_JOIN_REQUESTED` audit
  event. The challenge is consumed only when a request is created.
- **The phone-only User shell is deliberate and bounded:** the
  audit schema requires an actor (`audit_logs.actor_user_id` is
  NOT NULL with a user FK), so submission resolves/creates the
  phone-backed `User` with an upsert whose create carries only
  the verified phone and whose update is empty — no name, email,
  Clerk identity, role, `OrganizationMembership`, or session is
  ever created, and no `Member`, `Membership`, payment, or claim
  either (all asserted by database tests). The shell grants no
  authentication or authorization anywhere.
- **Existing members never produce requests:** the service
  re-resolves member candidates for the (gym, verified phone)
  inside the transaction, mirroring linking's partition. Any
  existing record — linkable, already linked to this user, linked
  to another user, or duplicated — yields no request row
  (`ALREADY_REGISTERED` for the caller's own states, the generic
  failure otherwise). The endpoint, never the UI, decides; the
  sign-in UI's "Request to join" entry is static and unconditional.
- **Duplicates:** a partial unique index
  (`member_join_requests_one_pending_per_phone` on
  `(organization_id, phone_number) WHERE status = 'PENDING'`)
  makes a second pending request per gym + phone impossible;
  concurrent submissions resolve to the existing request (a
  per-phone advisory lock serializes first-time submissions, and
  a P2002 from the index resolves to the already-pending outcome).
- **Queue and decisions** (`/app/org/join-requests`): OWNER /
  ADMIN / STAFF only (TRAINER excluded — the queue exposes phone
  numbers of non-members), scope pinned to the actor's own gym,
  oldest first, capped at 100 with the total pending count shown.
  A submitted request by itself does not activate a membership,
  confirm a fee, or record a payment; staff decide each request
  from the queue (Slice 2, below).
- **Join-intent OTP eligibility** (commit `e8122b1`):
  `requestMemberOtp` takes an explicit `intent`. Exactly `"join"`
  skips the member-row eligibility check and issues a real
  challenge to any valid phone, so a genuine newcomer can
  complete OTP; absent, `"link"`, or any unrecognized value keeps
  the original link-path behaviour byte-identically. Intent
  selects only the SMS-eligibility rule — never authorization —
  and the anti-enumeration response contract is unchanged (a
  real or synthetic `{ challengeId }` in every case). Rate
  limits count challenge rows regardless of intent, so the
  30-second cooldown and the 5/phone/hour and 100/gym/hour caps
  are shared across intents. A VERIFIED challenge is
  intent-agnostic by design: cross-intent use is neutralized by
  each consuming endpoint's own revalidation (a newcomer's
  challenge fails linking generically; a member's challenge at
  the join endpoint returns `ALREADY_REGISTERED`); challenge
  purpose-binding was considered and deliberately not
  implemented. Residual exposure, accepted and recorded: SMS can
  now be triggered to arbitrary numbers within the caps, and
  rotating across gyms multiplies the per-gym cap (tracked under
  M3 in §8). Live APITxT delivery remains unverified, as in §4.4.
- **Approve / reject decisions** (Slice 2, commit `1cc6b88`;
  service functions `approveJoinRequest` / `rejectJoinRequest`):
  each decision is ONE transaction — the actor's role is
  revalidated inside the transaction (their membership row in
  the request's own gym is locked `FOR UPDATE`; OWNER / ADMIN /
  STAFF only), a per-(gym, phone) advisory lock is taken, and
  the request flips only from PENDING (a conditional update), so
  concurrent or repeated decisions cannot both land. Approval
  then resolves the member exactly as linking does: a member
  linked to a different user, multiple unlinked records, or the
  requester already linked to a different member in the gym all
  abort the decision as a conflict and leave the request
  PENDING; exactly one unlinked record is **adopted** (only its
  `userId` is set — its staff-recorded name is kept; nothing is
  merged); otherwise a new member is created from the request's
  name and verified phone, linked to the requester's user. If
  the resolved member already has **any** membership, approval
  aborts — it never stacks a second period. Otherwise the
  initial membership is created from the staff-confirmed terms
  (plan, fee, start date — prefilled from the request, editable
  at decision time, validated server-side) with the expiry date
  **derived by `calculateExpiryDate`**, exactly as in staff
  member creation. The request row records `decidedByUserId`,
  `decidedAt`, and (on approval) `resultingMemberId`, and the
  decision audit (`MEMBER_JOIN_REQUEST_APPROVED` /
  `MEMBER_JOIN_REQUEST_REJECTED`) is written in the same
  transaction. Rejection creates nothing. Approval creates **no
  payment, no debt record, and no inferred historical dues**:
  the new membership's outstanding is the usual derived figure
  — its fee minus its confirmed payments — which at approval is
  simply the full fee, because no payments exist yet; money
  moves only afterwards, through the existing payment flows.
  The same advisory lock is also taken by staff member creation
  (`createMemberWithMembership`), whose duplicate-phone check
  now runs inside its transaction under that lock, so approvals
  and manual creation for the same gym + phone linearize (see
  §9 for the convention this depends on). After approval the
  requester gets no session from the decision itself; their next
  sign-in links idempotently.
- **The `resultingMember` foreign key is corrected:**
  migration `20261017130000_restrict_join_request_result_member_fk`
  changed the composite FK from `ON DELETE SET NULL` (which
  would also have tried to null the required `organization_id`)
  to `ON DELETE RESTRICT`, before any code wrote the field.
  Deleting a member that a decided request produced now fails,
  preserving decision provenance (verified against PostgreSQL:
  the constraint's delete action is `RESTRICT`, and a database
  test proves a referenced member cannot be deleted while an
  unreferenced one can). No application flow deletes members.

## 4.10 Payment reversals — merged to GitHub main, not deployed

Payment reversals are included in GitHub `main` in feature commit
`ca43dc3` ("feat: add auditable payment reversals", on top of
`fc94b29`), followed by documentation commit `a8f5a2c`.
CI run `39649256109` on `a8f5a2c` completed successfully,
including build, database tests, database-upgrade, and e2e-auth.
The feature is merged and CI-verified, but it is not deployed.

An authorized staff user can reverse a confirmed payment, in
part or in full, by appending a `PaymentReversal` record
(migration `20261021120000_add_payment_reversals`; §5):

- Only OWNER and ADMIN may reverse; STAFF may record payments
  but never reverse them. The actor's role is revalidated
  inside the transaction.
- The original `Payment` record is never updated or deleted;
  the ledger stays append-only, and the reversal's payment
  link is `ON DELETE RESTRICT`.
- Amounts are exact integer paise, and the cumulative
  reversals against one payment can never exceed its amount —
  enforced under a lock on the payment row, so concurrent
  reversals cannot jointly over-reverse. A reversal and its
  `PAYMENT_REVERSED` audit event commit in one transaction,
  and a client idempotency token (unique per organization)
  makes a retried submission resolve to the original reversal.
- Every paid and outstanding figure derives net — confirmed
  payments minus their reversals — through the one aggregation
  (`sumConfirmedPaymentsByMembership`). A fully reversed
  payment stays visible in the payment history, marked
  "Fully reversed", with its Reverse action disabled.
- Each reversal carries a required reason category (six
  values) and an optional explanation of at most 280
  characters, stored on the reversal record only. Members see
  their reversals with plain-language reason labels; the
  member-facing view excludes staff identity and the free-text
  explanation.
- A reversal records a ledger correction only: it does not
  initiate or verify a bank or payment-gateway refund, it
  does not reopen a payment claim (a claim behind a reversed
  payment stays CONFIRMED), and it never changes membership
  dates or expiry.

Release gates are unchanged (§8): the reversal migration has
been verified only against a disposable local database, not
on staging, and hosting/provisioning, production Clerk, live
APITxT OTP delivery verification, and a tested backup/restore all remain
outstanding.

## 4.11 SaaS trial & manual subscriptions (implemented on branch `feature/saas-trial-subscriptions`, not yet released or deployed)

Implemented end to end on top of `main` at `9515714` (plus the
M1 bounded-list hardening, committed as `3e2267e` on the same branch,
preserved untouched):

- **Schema + migration `20261025125054_add_saas_subscriptions`:**
  `organization_subscriptions` (1:1 trial/paid/suspension state),
  `saas_trial_claims` (permanent ledger; global uniques on stable
  Clerk owner ID and canonical E.164 verified phone; organization link
  `Restrict`), `saas_subscription_payments` (append-only, exact
  `DECIMAL(12,2)`, per-org idempotency key), `saas_offer_requests`
  (`REQUESTED/APPROVED/DECLINED/ACCEPTED`, 5%/10% only on approval,
  partial unique index: one pending request per gym). Audit reuse:
  existing `audit_logs` with `SAAS_*` events, phone values masked.
- **Trial claim** (`createOrganizationWithSubscription`, onboarding
  action): verified phones come from Clerk's Backend API
  (verification status exactly `verified`, never browser input),
  canonicalized to E.164 (`src/lib/saas-phone.ts`; bare 10-digit
  numbers default to India, other countries must arrive with `+`).
  Claim attempts serialize on advisory locks (owner, then phones in
  sorted order); a P2002 backstop retries creation once, trial-less.
  No verified phone → gym created in `PENDING_PAYMENT`; Clerk lookup
  outage → creation aborts (retryable), never silently trial-less.
- **Entitlement** (`src/lib/server/subscriptions.ts`): effective state
  derived at request time (suspension override → paid → trial →
  expired → pending; live only while `now < endsAt`, exact-expiry
  tested). Owner/staff pages use
  `requireEntitledOrganizationContext` (restricted → `/app/subscription`),
  member pages use `requireEntitledMemberContext` (restricted →
  `/member/restricted`), mutations assert before and inside their
  transactions, and member API routes return 403
  `SUBSCRIPTION_RESTRICTED`. The subscription screen itself is ungated
  so restricted owners can always reach it.
- **Platform admin** (`/platform-admin`, allowlist
  `PLATFORM_ADMIN_CLERK_USER_IDS`, comma-separated Clerk IDs,
  fail closed; gym roles grant nothing): live metrics + searchable org
  list, detail page with payment/suspend/extend/reactivate/offer
  actions, all validated, transactional, and audited. Recording a
  payment does not clear a suspension; reactivation without a live
  entitlement requires a paid period in the same call.
- **Owner UI:** trial banner + final-48-hour offer prompt on the org
  home (prompt only while live, ≤48h remain, no pending/approved
  offer, not dismissed), full status/offer/payment view on
  `/app/subscription`. No price, support contact, or payment link is
  invented anywhere.
- **Tests:** unit coverage for phone canonicalization, resolver
  boundaries, allowlist/validators, payment idempotency (including
  reactivation tokens), and subscription-page integrity, plus a
  24-test real-PostgreSQL suite (`saas-trial-db.test.ts`,
  registered in `scripts/run-db-tests.mjs`) covering
  one-trial-per-owner/phone, formatting collision, concurrent claims,
  Restrict permanence, entitlement states, payment atomicity with
  member-payment isolation, suspend/reactivate (including replay,
  conflicting-payload, cross-gym, stale, and concurrent-submission
  cases), suspended-offer rejection, and offer
  idempotency/window/percentage rules.
  Existing DB suites' fixtures seed a live-trial subscription row to
  mirror onboarding (their intent unchanged); existing page-coherence
  tests were updated to the entitled context wrappers (strictly
  stronger: session + entitlement).
- **Not done / still gated:** nothing here is pushed, deployed, or
  released. No payment gateway, pricing, support channel, or
  production Clerk instance is implied. The platform-admin allowlist
  must be set in the deployment environment before `/platform-admin`
  admits anyone.
- **India-only owner phone entry (2026-10-25, same branch):** onboarding now collects exactly 10 digits with a
  separately displayed `+91` prefix. Strict server parsing
  (`parseIndianMobileInput`, `/^[6-9][0-9]{9}$/`) rejects
  country-code, leading-zero, first digits 0–5, spaced, punctuated,
  short, long, alphabetic, and non-ASCII input
  without truncation; the entered number must match a canonicalized
  verified Clerk number (`findMatchingVerifiedPhone`) or the gym is
  created in `PENDING_PAYMENT` with an explanatory notice. The
  `saas_trial_claims` uniques, advisory locks, and claim path are
  untouched; the lenient Clerk-value canonicalizer is unchanged. E2E
  auth setup fills the field from `CLERK_E2E_OWNER_PHONE`, which must
  match a verified number on the fixture account (unverifiable here:
  no live Clerk instance).
- **Final validation (2026-10-25, this branch, disposable local DB):**
  Prisma schema valid; lint 0 errors (1 pre-existing k6 warning);
  typecheck exit 0; unit suite 816 passed / 120 skipped; full
  `test:db` 164 passed / 0 skipped (SaaS suite 16/16); production
  build exit 0, 31 routes including `/platform-admin`,
  `/app/subscription`, `/member/restricted` (placeholder Clerk keys
  for page-data collection only). Two review caveats found during
  this pass were fixed before validation: dashboard headline metrics
  are now global rather than search-filtered, and the payment form
  carries one idempotency token per render so a double submit replays
  instead of recording twice. One disclosure: the generated migration
  also renames a pre-existing member-OTP index to Prisma's
  conventional name (pure rename, no data effect); it is kept so the
  migration matches what was applied to the disposable test DBs.
- **Final validation (2026-10-29, this branch, disposable local DB):**
  Prisma schema valid; lint 0 errors (1 pre-existing k6 warning);
  typecheck exit 0; unit suite 829 passed / 128 skipped; full
  `test:db` 172 passed / 0 skipped (SaaS suite 24/24, including the
  suspended-offer, payment-idempotency, reactivation-replay, and
  cross-gym concurrency cases); production build exit 0, 31 routes
  (placeholder Clerk keys for page-data collection only).
- **Launch-readiness sprint fixes (2026-11-27, committed as `efcf025`,
  unit-test verified in §6):** (1) a standalone SaaS payment replay with
  *different* payment details silently returned the original —
  `recordSaasPaymentAndActivate` now compares amount/dates/period/
  reference/notes via shared `isSameSaasPayment` and throws a
  validation error on mismatch; an identical retry still replays with
  no second row or audit. (2) Reactivation silently dropped a
  supplied payment when a live trial remained — a supplied payment is
  now always recorded (+ paid window + `SAAS_PAYMENT_RECORDED`
  audit) before the suspension is cleared. (3) A dismissed offer
  prompt reappeared on `/app/subscription` — both the org home and
  the subscription page now use one shared `shouldShowOfferPrompt`
  rule (window + owner + no pending/approved offer + not dismissed).
  Left open: `updateMember` asserts entitlement only before the
  write, with no in-transaction re-assert (unlike the other
  mutations); offer actions enforce OWNER-only at the server-action
  layer, not inside the service transaction — tightening that would
  break the frozen `saas-trial-db.test.ts` fixture, which calls the
  service with a non-member admin user, so it needs a deliberate
  signature/test change, not a quiet fix.
- **Pre-commit security closure (2026-11-27, committed as `efcf025`,
  §4.11 gaps above now CLOSED):** (1) `updateMember` now runs its whole
  write inside `db.$transaction`: the actor's earliest membership
  row is locked `FOR UPDATE` and the edit permission re-derived from
  the locked row (the payments/staff pattern), entitlement is
  re-asserted via `assertOperationsAllowedInTransaction`, and the
  member lookup, validation, duplicate check, and update all run in
  the same transaction in the same order as before. New
  `members-update-db.test.ts` (4 tests): happy path, suspended gym
  writes nothing, a demotion that commits while the update waits on
  the actor lock is denied (deterministic), cross-org id is a
  not-found. (2) Offer operations are OWNER-only at the service
  boundary: `requestSaasOffer` / `acceptSaasOffer` /
  `dismissOfferPrompt` now call `requireGymOwnerInTransaction`
  first (locked earliest-membership row, role must be OWNER,
  organization must match the caller's row); a platform
  administrator has no gym membership and never passes — their
  offer power remains `reviewOffer` (approve/decline) only.
  `dismissOfferPrompt` now takes the actor's user id (it previously
  took no actor at all); the subscription action passes it, and the
  frozen `saas-trial-db.test.ts` fixture was updated intentionally:
  offer tests now seed a real OWNER member, and a new role test
  proves STAFF, ADMIN, a platform admin, and another gym's OWNER
  are all denied request/accept/dismiss while the OWNER succeeds.
  (3) The org home page now uses the shared `shouldShowOfferPrompt`
  rule instead of its own inline copy — the review found the inline
  copy had drifted from the subscription page (same outcome today,
  a future divergence waiting to happen). Honest limit on (1): the
  entitlement re-read is a plain read through the transaction
  client (the shared helper's convention), so a suspension that
  commits after that read but before the transaction commits would
  not be observed; only the actor-lock ordering is provably serial.
  Closing that window would mean locking the subscription row in
  the shared helper — a change to every mutation, proposed as a
  follow-up, not done silently here.

## 4.12 Membership renewal (implemented on branch `feature/saas-trial-subscriptions`, not yet released or deployed)

- **What it does:** `renewMembership` (`src/lib/server/members.ts`)
  starts a member's next period as a NEW Membership row; the old row
  is never modified. Renewing on or before expiry chains the new
  start to the day after expiry; renewing after expiry starts today
  (UTC days, `deriveRenewalStartDate`). Plan and fee default from
  the current period and are staff-confirmable; the expiry is
  staff-supplied (prefilled with an editable suggestion) and
  validated against the derived start — the service does no
  plan-duration arithmetic. OWNER/ADMIN/STAFF only; entitlement
  asserted before and inside the transaction; foreign member IDs
  return the identical not-found. One `MEMBERSHIP_RENEWED` audit
  per renewal, atomic with the row. Design:
  `docs/features/membership-renewal.md`.
- **Replay safety:** the renewal form's H4 token is required and
  stored on the created row (`renewal_idempotency_key`, migration
  `20261030120000_add_membership_renewal_idempotency_key`,
  expand-only) under an organization-scoped unique. Identical
  retries resolve to the original with no second row or audit;
  conflicting reuse is rejected. Resolution is three-layered
  (pre-transaction, in-transaction under token-then-member advisory
  locks, unique-violation backstop) and runs only after the
  caller's current authorization is re-verified. Concurrent
  different-token renewals serialize on the per-member lock and
  chain without forking.
- **Money and claims stay per-period:** renewal creates no Payment,
  claim, or reversal; the old period's outstanding stays on the old
  period. Pending claims do not block renewal (the form shows the
  count) and stay attached to their original period — confirming
  one after renewal pays the old period. The member detail page
  shows earlier periods read-only in a bounded Past memberships
  section (10 periods, per-period histories bounded as elsewhere);
  per-period paid/outstanding always derive from the central
  funnel. Member detail now loads the current period plus that
  bounded history with batched totals (one funnel call, one grouped
  pending-claim count).
- **Validation (2026-10-30, this branch, disposable local DB):**
  Prisma schema valid; lint 0 errors (1 pre-existing k6 warning);
  typecheck exit 0; unit suite 872 passed / 137 skipped; full
  `test:db` 181 passed / 0 skipped, including the new 9-test
  renewal DB suite (chaining with the old row byte-identical,
  expired → renewed → self check-in restored, same-token replay
  and conflict, concurrent same- and different-token submissions,
  cross-gym not-found with zero writes, TRAINER and suspended-gym
  denial, claim attachment). Production build exit 0 (placeholder
  Clerk keys for page-data collection only). Not pushed, merged,
  or deployed; the expand migration has run only on disposable
  local databases.

## 4.13 Reports and exports (new in the 2026-11-27 sprint, committed as `efcf025`)

No reports or exports existed before this sprint. Now implemented
and unit-test verified (§6), not yet DB- or staging-verified:

- `src/lib/server/reports.ts`: `getReportSummary(userId, from?, to?)`
  — org resolved from the caller's own membership; member/membership
  counts from latest periods; revenue = confirmed payments in range
  net of reversals; outstanding = fee − net paid via the central
  `sumConfirmedPaymentsByMembership` funnel (claims never counted);
  today's check-ins/open sessions (Kolkata day); pending-claim count;
  expiring-soon + top-outstanding lists (bounded 10); zero-filled
  daily revenue/attendance series. Range: UTC calendar days, default
  last 30, max 366, validated. TRAINER sees member/attendance
  figures only (`moneyVisible=false`, revenue/outstanding null,
  payments export denied).
- `/app/org/reports` page + CSV export route (`GET
  ?type=members|payments|attendance&from&to`, RFC-4180 escaping,
  `Content-Disposition: attachment`, `Cache-Control: no-store`,
  400 validation / 403 authz / 503 DB-unavailable).
- Owner dashboard (`/app/org/page.tsx`) is no longer a link hub: it
  renders "Today at a glance" (total/active/expiring/expired
  members, today's check-ins, in-gym-now, outstanding for staff
  roles) plus a "Needs attention" section linking expiring
  memberships and pending claims.
- Two further journey fixes in the same pass: the members-list
  status filter matched *any* membership period (a renewed member
  appeared under EXPIRED); both filters now apply to the derived
  latest period — the filtered path loads all tenant-scoped
  candidates before paginating (known M1b gap, acceptable at pilot
  scale, revisit past ~500 members). The attendance page had no
  manual check-in entry; it now has a staff search with a check-in
  per result and "Already in gym" for open sessions. Member home
  session expiry now renders as a Kolkata date-time instead of a raw
  ISO timestamp. Member import (UX spec §11.4) remains unbuilt.

## 4.14 PWA and mobile groundwork (2026-11-27 sprint, committed as `efcf025`; UI ported in Phase 14C, §4.16)

- `public/manifest.webmanifest` (new; no `public/` directory existed)
  + placeholder `public/icon.svg` (hand-drawn, no download) +
  manifest/viewport/theme-color metadata in the root layout. 4
  manifest tests pass. **Installable PNG icons now exist**
  (Phase 14C Slice 2): `public/icons/icon-192.png` and
  `public/icons/icon-512.png`, self-owned and rasterized from the
  app's own `icon.svg`; the manifest lists them as `any` (192 and
  512) and `maskable` (512), and the root layout sets the Apple
  touch icon. Installability is still **not claimed as verified
  end to end** — no live install test has been run against staging.
  **No service worker exists** — documented as the gap rather than
  adding an untested one; offline writes are not supported and
  authenticated/tenant data must never be cached without a caching
  review.
- Global mobile foundations in `globals.css`: body padding 2rem →
  1rem under 44rem, 16px form controls under 44rem (prevents iOS
  Safari auto-zoom), responsive images. Limitation: CSS-module
  inputs using `font: inherit` still inherit 15px on small screens;
  those modules need their own 16px rule in their surface slice.
  Tables already switch to cards / horizontal scroll at mobile
  widths. The dark shell is now ported for the workspace and member
  surfaces (Phase 14C Slices 3–4, §4.16): the workspace has the
  reference charcoal pill navigation and the member area has a
  five-tab bottom bar with a shared content layer; the member
  sign-in/OTP flow inherits the member shell's dark form controls
  and typography, though its buttons were not individually
  classified as primary/secondary. The interim shell (body padding
  2rem, 42rem centered main) remains for surfaces not yet sliced
  (platform-admin, subscription, onboarding).
- Health/readiness verified, no change needed: `GET /api/health`
  is shallow liveness (200, no DB touch); `GET /api/ready` runs one
  `SELECT 1` (200 ready / 503 generic body, correlation ID, single
  structured log line, bounded by the 15s statement timeout).

## 4.15 Deployment, backup, and OTP activation runbooks (new, 2026-11-27; deployment runbook refreshed 2026-12-04, Slice 6)

- `docs/deployment-runbook.md`: build/start, full env-var table,
  first-deploy sequence, health/readiness semantics, smoke-test
  curl commands, rollback, and the Railway discrepancy analysis
  (§7). Records that the repo has no `railway.json`/`nixpacks.toml`
  (Railway uses Nixpacks defaults) and that the `Procfile`
  `release:` line is Heroku-only and does not run on Railway —
  `prisma migrate deploy` must be set as the Railway pre-deploy
  command or the first deploy boots with no tables. Refreshed
  2026-12-04 (Phase 14C Slice 6) to record the correct deploy
  branch state (18 migrations; the Phase 14C chain on
  `integration/phase14c-slice4-member-experience`, not yet merged
  into the deploy branch), the integration sequence (merge the UI
  chain into the deploy branch first — a fast-forward — then deploy
  the branch tip), the pre-migration backup requirement, and the
  PWA icons now existing (Slice 2).
- `docs/backup-restore-runbook.md`: `pg_dump --format=custom
  --no-owner` procedure, restore drill into a disposable DB,
  staging recovery, migration-failure recovery. Never executed
  against a live staging database.
- `docs/otp-apitxt-activation.md`: the exact final APITxT
  activation procedure (§4.4).

## 4.16 Phase 14C UI — landing, PWA, workspace navigation, member experience (committed 2026-11-28–29, not yet merged or deployed)

The approved design system (`docs/ui-design-system.md`,
`docs/reference-ui-spec.md`) is now ported to the four product
surfaces in four local commits on top of Phase 3 (`a4ada67`), in
a linear chain. Each slice was implemented in its own worktree,
reviewed, and committed separately; nothing is pushed, merged, or
deployed. The chain tip is `0c00b8f` on
`integration/phase14c-slice4-member-experience`. It is **not** on
the deploy branch (`integration/apitxt-member-otp`, currently at
`a4ada67`): staging cannot show the new UI until the chain is
merged into the deploy branch. The merge is a fast-forward
(`a4ada67` is an ancestor of `0c00b8f`), so it cannot conflict.
See `docs/deployment-runbook.md` for the integration sequence.

- **Slice 1 — landing and sign-in** (commit `1460b19`, 6 files,
  +1258/−15): the marketing landing page and the staff sign-in page
  ported from the Stage 0 draft (PR #8, `323dece`), with two copy
  fixes (the CTA reads "Staff Login" since members use phone OTP,
  not Clerk; the footer gains a "Member check-in" link to
  `/member/scan`). Token conversion (131 hex values → 9 approved
  tokens, 8 documented literals kept). `next.config.ts` gains the
  Pexels `remotePatterns` (`images.pexels.com`,
  `videos.pexels.com`). The landing links staff to `/sign-in` and
  members to `/member/scan`; the sign-in page renders the Clerk
  `<SignIn />` widget. No trial, pricing, testimonial, or product
  claim anywhere. **Unverified:** the `<SignIn />` widget has never
  rendered against a real Clerk instance (placeholder keys
  307-redirect); the Pexels photos/video are external CDN assets
  whose licensing is unverified and which must be self-hosted
  before a public launch (§8 item 9, §4.14).
- **Slice 2 — PWA entry** (commit `532f277`, 4 files): self-owned
  raster icons `public/icons/icon-192.png` (6,334 bytes) and
  `public/icons/icon-512.png` (16,864 bytes) — black canvas, lime
  tile, dark G, maskable-safe — plus the manifest icons array and
  the Apple touch icon in the root layout. No service worker and no
  offline code, deliberately deferred. Installability is not
  claimed as verified end to end (no live install test).
- **Slice 3 — workspace navigation** (commit `5cbac8a`, 15 files,
  +1411/−127): a scoped dark workspace shell
  (`src/app/app/layout.tsx`, using `requireOrganizationContext`,
  deliberately not the entitled variant so `/app/subscription`
  stays reachable without a redirect loop) with a centered charcoal
  pill nav, white active capsule, lime focus ring, and 44px targets.
  Role matrix: OWNER/ADMIN all 8 items, STAFF 7 (no Staff),
  TRAINER 5 (Dashboard, Members, Attendance, Reports, Settings).
  The dashboard is restyled (metric cards + panels; calculations
  and data sources unchanged). **TRAINER financial restrictions,
  enforced server-side as well as in the UI:** no Outstanding
  column or payment status in the members list, no Financial or
  Past memberships section on member detail, the members CSV has
  6 columns (no Payment status, Fee, Paid, Outstanding) versus 10
  for OWNER/ADMIN/STAFF, and the payments CSV stays denied to
  TRAINER (`src/lib/server/reports.ts` gates the money columns by
  `canViewMoneyReports`). The MEMBER role is covered by the same
  rule on the staff members list. **Unverified:** the authenticated
  dashboard was never visually verified (placeholder keys).
- **Slice 4 — member experience** (commit `0c00b8f`, 22 files,
  +1734/−46): a scoped dark member shell (`src/app/member/layout.tsx`,
  nullable `getMemberContext()`, no new entitlement gating) with
  five bottom tabs (Home, Check-in, Attendance, Membership, More),
  a gym-name header, 44px targets, and safe-area padding
  (`viewportFit: "cover"` added to the root viewport). Real member
  Home (greeting, membership summary, open session shown once and
  excluded from the recent five visits, Check-in action shown even
  when expired — the check-in page enforces the block); a real
  Membership page (plan, status, dates, days remaining, payment
  status; expired reads exactly "Please see the front desk.");
  a More page (Payments and Profile only, no announcements); a
  Profile page (name, phone, role, session expiry, gym name) with
  a sign-out button that calls the existing
  `POST /api/member-auth/logout` endpoint and redirects client-side
  to `/member/sign-in` (the endpoint returns JSON, not a redirect);
  and a shared content layer (headings, cards, 44px lime-pill
  primary actions, charcoal secondary, amber expired notice).
  Authorization is unchanged: each data page uses
  `requireEntitledMemberContext()` (Home uses the nullable context
  + restricted redirect + claim scope), no Clerk in the member area,
  no client-supplied IDs. **Unverified:** live Clerk verification
  is still open; the safe-area inset is only exercisable on a real
  iOS device.
- **Non-blocking limitations (accepted, recorded):** the
  `daysRemaining` + `formatDaysRemaining` helpers are duplicated
  verbatim in Home and Membership (consolidation needs a library
  change, out of scope); at 390px the active "Membership" tab label
  is tight (bold 73px in a 76px tab, ~1.5px of white each side —
  fits, readable, not clipped); the sign-in form's five buttons
  were not individually classified as primary/secondary (they get
  the default secondary treatment from the content layer).
- **Validation (combined chain, 2026-11-30):** typecheck exit 0,
  lint 0 errors (1 pre-existing k6 warning), full unit suite 1108
  passed / 159 skipped, production build exit 0 (worktree and
  isolated scratch copy, active and expired states), responsive
  preview at 390px/1280px (no horizontal overflow, 44px targets,
  lime focus ring, safe-area clearance, expired notice). The
  Playwright e2e smoke spec (`tests/e2e/smoke.spec.ts`, 2 tests)
  has never been executed; the DB suite was not rerun on the UI
  chain (no database change). See §6.

# 5. Data

Twelve migrations, all covered by CI: run `39115484351` on
`49e4959` completed SUCCESS, and the workflow's db-tests and
e2e-auth jobs each apply migrations with `prisma migrate
deploy` to a disposable PostgreSQL 16. The workflow's
db-upgrade job additionally upgrades a database seeded at the
pinned `a046fcb` schema (10 migrations) to HEAD and asserts
the seeded rows survive (§6). All twelve are also
verified locally by direct `prisma migrate deploy` against
PostgreSQL 16 (exit 0):

`20260928204500_add_application_user`,
`20260928213000_add_organizations_and_memberships`,
`20260929230000_add_organization_profile_fields`,
`20261001020000_add_members_and_memberships`,
`20261008230000_add_payments_and_audit_log`,
`20261009010000_add_member_otp_challenges`,
`20261009110000_add_member_sessions_and_phone_identity`,
`20261010103000_add_attendance_sessions`,
`20261011120000_add_payment_claims`,
`20261014120000_add_payment_idempotency_key` (nullable
`payments.idempotency_key` plus its unique index; keyless payments
never collide),
`20261017120000_add_member_join_requests` (the `member_join_requests`
table with composite tenant keys and the partial unique index that
caps one PENDING request per gym + phone; §4.9),
`20261017130000_restrict_join_request_result_member_fk` (the
`resultingMember` composite foreign key's delete action changed
from SET NULL to RESTRICT; no data changes; §4.9).

A thirteenth migration, `20261021120000_add_payment_reversals`
(the `payment_reversals` table with composite tenant keys,
the organization-scoped idempotency unique, and the backing
`payments(organization_id, id)` unique index; §4.10), is
included in GitHub `main` via commit `ca43dc3`. CI run
`39649256109` successfully applied all migrations to disposable
PostgreSQL 16 for db-tests and verified the upgrade path from
the pinned previous schema with seeded-row survival. No staging
or production database has been migrated.

Five further migrations exist on branch
`integration/apitxt-member-otp` (PR #9, unmerged), committed as
part of the launch-readiness sprint (`efcf025`) and its
predecessors, all applied to disposable local
PostgreSQL 16 via `prisma migrate deploy` (18 migrations total,
`migrate status`: up to date, §6): `20261025125054_add_saas_subscriptions`
(§4.11), `20261030120000_add_membership_renewal_idempotency_key`
(§4.12), `20261105120000_replace_otp_provider_session_with_hash`
(§4.4), `20261106120000_add_rate_limit_buckets` (§4.4, M3a/M3a.1),
and `20261127120000_add_member_otp_challenge_indexes` (sprint,
§4.4 — two additive indexes only). Phase 3 (`a4ada67`, committed
2026-11-27) is lockfile-only for dependencies
(`source-map-js` 1.2.2 / `fast-uri` 3.1.9) plus a
`prisma.config.ts` `.env.local` loading fix; neither changes any
migration. The Phase 14C UI chain (§4.16) adds no migration. No
staging or production database has been verified as migrated
through all 18 — the hosted staging database's applied migration
state is unverified (no `prisma migrate status` output exists for
it in this repository; see `docs/deployment-runbook.md` §3 for the
pre-deploy status check).

# 6. Testing and CI (verified evidence)

CI (`.github/workflows/ci.yml`) has four jobs; run `39115484351` on
`49e4959` completed **SUCCESS**:

- **build**: install, Prisma generate + validate, lint,
  typecheck, Vitest, Playwright browser smoke tests, production
  build, docs consistency check.
- **db-tests**: migrations applied to a disposable
  PostgreSQL 16, then the real-database suites via
  `scripts/run-db-tests.mjs`, which fails closed on any skip or
  failure.
- **db-upgrade**: the pinned previous release (`a046fcb`,
  10 migrations) is applied to a disposable PostgreSQL 16, a
  small synthetic fixture is seeded, and the same database is
  upgraded to HEAD's migrations via
  `scripts/run-upgrade-test.mjs`; seeded-row survival, the
  resulting-member FK's RESTRICT action, and `test:db` against
  the upgraded database are all asserted. The runner refuses
  any non-disposable target before contacting a database
  (anchored `gymsaas_upgrade` naming, loopback hosts only, no
  target-overriding query parameters, and an explicit
  confirmation marker). Informational — not a required check.
- **e2e-auth**: authenticated OWNER smoke test through the
  real Clerk sign-in path against a disposable database.

Verified counts at the current baseline `49e4959`: Vitest
**711 passed / 93 skipped** (the skips are the database-gated
suites, which run under `test:db`, plus a small number of
pre-existing conditional skips); `test:db` **128/128 passed,
0 skipped** on real PostgreSQL 16 (including the join-request
submission, decision, and concurrency suites alongside
pool-configuration and payment-idempotency); Playwright default
suite **22 tests passed** in the build job (plus the separate
e2e-auth smoke suite, also green). The same battery was run
locally before the push (Node **20.20.2**, the CI Node major)
with identical results, and CI run `39115484351` confirms them
on GitHub. History note: commit
`885569f` is a temporary CI diagnostic from the Playwright
troubleshooting period; it is superseded and inert — no revert is
required.

Local verification was recorded before the final comment-only
cleanup and remains historical evidence only: Vitest
**766 passed / 108 skipped**, `test:db` **147/147 passed,
0 skipped** on disposable PostgreSQL 16, and lint, typecheck,
and production build passed. CI run `39649256109` on
`a8f5a2c` independently verifies the pushed feature and
documentation commits. Its build, db-tests, db-upgrade, and
e2e-auth jobs all succeeded. The database-upgrade job seeded
the pinned `a046fcb` schema and upgraded through all 13
migrations with seeded-row survival asserted. The migration
has not been applied to staging or production.

**Launch-readiness sprint validation (2026-11-27, this branch;
the sprint work is now committed as `efcf025`, disposable local
PostgreSQL 16, Node 24.22.1 — outside the `>=22.12 <23` engine
range, noted):**
Prisma schema valid; lint 0 errors (1 pre-existing k6 warning,
unused eslint-disable in `scripts/load/k6/lib.js`); typecheck
exit 0; unit suite **1006 passed / 154 skipped, 0 failed** (the
skips are the DB-gated suites); `test:db` **198/198 passed, 0
skipped** on fresh disposable databases (15 files, 18
migrations), verified on two separate fresh databases; production
build exit 0 with placeholder Clerk keys (the build fails locally
without Clerk keys — pre-existing and known: `.env.local` holds
only `DATABASE_URL` + `APP_URL`, Clerk dev keys are absent and
must be added by the owner; CI supplies real test-mode keys).
Two honesty notes: (a) one earlier fresh-DB `test:db` run showed
197/198 with the failing test unidentified (output was truncated
before the name was captured) and was not reproduced on the two
clean runs; (b) re-running the suite twice against the *same*
disposable DB failed the renewal suite on a hardcoded seed phone
(`users_phone_number_key`) — fixed in the sprint by deriving the
seed phone from the run ID, and the renewal suite now passes 9/9
twice on the same DB. The db-upgrade job and the Playwright
suites were not re-run locally in this sprint (CI covers them on
the PR; Playwright needs a real Clerk instance and browser egress
this VM lacks).

**Pre-commit security closure validation (2026-11-27, same branch;
the tree is now committed as `efcf025`, disposable local
PostgreSQL 16):** the VM had
replaced PostgreSQL entirely since the sprint; the package was
reinstalled from the local `.deb` cache (all dependencies present,
including `libllvm17t64`) and the cluster recreated, then
`repair_local_pg.py` restored `gymsaas_dev` and re-ran the suite.
Unit **1006 passed / 159 skipped, 0 failed** (88 files passed, 7
skipped — the 5 extra skips are the new DB-gated tests);
`test:db` **203/203 passed, 0 skipped** (16 files, 18 migrations)
on a fresh disposable database; lint 0 errors (1 pre-existing k6
warning — the one new warning found in review, an unused test
helper parameter, was fixed, not waived); typecheck exit 0;
`prisma migrate deploy` + `migrate status` on a separate fresh
disposable database: 18 migrations, schema up to date, schema
valid; production build exit 0 with placeholder Clerk keys (34
static pages). `npm audit` remains **blocked** in this VM (audit
endpoint error, same registry block as the sprint) — unmeasured,
not zero. Playwright still not run locally (same reason as above).
No CI run covers the closure tree yet.

**Phase 14C validation (2026-11-28–30, combined chain
`1460b19` → `532f277` → `5cbac8a` → `0c00b8f`, local worktrees,
placeholder Clerk keys):** typecheck exit 0; lint 0 errors
(1 pre-existing k6 warning); full unit suite **1108 passed /
159 skipped, 0 failed** (100 files passed, 7 skipped) on the
combined chain; production build exit 0 in the worktree and in an
isolated scratch copy (active and expired member states);
responsive preview at 390px and 1280px with no horizontal
overflow, 44px touch targets, a 2px lime focus ring, safe-area
clearance, and the expired notice verified (see §4.16). The DB
suite was **not** rerun on the UI chain (it makes no database
change); the last `test:db` run is the 203/203 above. The
Playwright e2e smoke spec (`tests/e2e/smoke.spec.ts`, 2 tests:
home h1 + `/api/health`) has never been executed — no
`test-results/` or `playwright-report/` output exists. No CI run
covers the UI chain yet.

# 7. Deployment state

**Nothing is deployed anywhere, and nothing has been provisioned.**
GitHub `main` includes payment reversals through `a8f5a2c`;
CI run `39649256109` passed all four jobs for that commit.
The repository is host-compatible (Procfile with release-phase
`prisma migrate deploy`, Node `22.x` engine pin, Prisma CLI in
production dependencies) but no host, database, domain, or
environment exists. **Hosting decision (owner, 2026-10-20):
Railway**, superseding ADR 004's Render recommendation (ADR text
unchanged, still Proposed/Render). Constraints: monthly budget
target ≈ $5; Singapore acceptable subject to data-residency
requirements; staging first, synthetic data only, no production
launch yet. Railway Postgres PITR/HA gating and retention remain
**unverified**; estimated always-on staging $3.50–6.50/mo makes
the $5 target borderline. A production-readiness audit was
completed on 2026-10-15 against `a046fcb`; its open items are
reflected in §8. No environment should hold real pilot data until
backup and restore requirements are satisfied and a restore has
been tested.

**Railway staging (project `gym-saas-staging`) — status unknown,
discrepancy unresolved (2026-11-27).** The goal record says the
staged web service is configured but blocked until the Clerk keys
are added, after which the first deployment is attempted. Two
earlier observations conflict and cannot be reconciled from the
evidence available: (a) external smoke tests reported
`/api/ready`, `/api/health`, `/`, and `/sign-in` returning HTTP
200 — if that hit staging, `/api/ready` 200 requires a live app
process *and* a reachable DB answering `SELECT 1`; (b) a later
Railway control-plane check reported the staging web service
offline with no active deployment. Both can be true at different
times (up during the smoke test, down later — crash, stopped
service, exhausted credits, or a check against the wrong
project/environment/service). The goal directory holds only
`GOAL.md` — no deployment log, domain, service ID, or dashboard
export — and the repo holds no Railway identifiers. Unresolvable
without dashboard access; `docs/deployment-runbook.md` §7 lists
the 6 exact checks that settle it. No login, restart, deploy, or
upgrade was performed in this sprint. Staging preconditions before
any deploy: the Phase 14C UI chain merged into the deploy branch
(fast-forward; see §4.16 and `docs/deployment-runbook.md` §3),
Clerk dev keys in Railway variables, `prisma migrate deploy` set
as the pre-deploy command (the Procfile release line does not run
on Railway), a pre-migration `pg_dump` taken
(`docs/backup-restore-runbook.md` §1), `MEMBER_OTP_HMAC_SECRET` +
`RATE_LIMIT_HASH_SECRET` provisioned, `APITXT_API_KEY` only for
an explicitly controlled delivery test, `RATE_LIMIT_IP_MODE`
kept at `shadow`.

# 8. Known launch blockers and outstanding work

Supported by current repository evidence unless marked otherwise:

1. **Hosting decision and provisioning** — ADR 004 unresolved; no
   production Clerk instance, domain, or environment variables exist
   outside CI. Stage 0 (staging, synthetic data only) is the agreed
   first step once a provider is chosen.
2. **APITxT live verification** — account default SMS OTP route
   configuration for the owner's selected no-DLT route, the API
   key and OTP HMAC secret (via secure configuration only), and
   one live OTP round-trip are all outstanding; until then member
   sign-in is unverified end to end. Integration code is complete
   and mock-verified, including the sprint fixes in §4.4; the exact
   activation procedure is now written in
   `docs/otp-apitxt-activation.md`. One open item remains: written
   APITxT confirmation that the system-default SMS config delivers
   for this account when `template_id` is omitted.
3. **Backups and restore** — no backup schedule, restore drill, or
   off-platform copy exists for any future production database;
   recovery testing is an ADR 004 requirement before real data.
   The procedure and drill are now written
   (`docs/backup-restore-runbook.md`) but have never been executed
   against a live staging database. Railway managed-backup/PITR
   plan-gating is still unverified.
4. **Monitoring / alerting** — H3 structured logs are emitted to
   the platform log drain, but there is no log shipping, alerting,
   uptime monitoring, or error tracking; ADR 007 still Proposed
   (Sentry the leading candidate) and `SENTRY_DSN` in `.env.example`
   is read by no code. Optional configuration is documented in the
   deployment runbook; no plan was purchased.
5. **Membership renewal — Implemented on the feature branch,
   not yet released.** Renewal creates the next period as a new
   row with token-based replay protection; money and claims stay
   per-period, and earlier periods show read-only on the member
   page (§4.12). Payments still explicitly do not renew. What
   remains is release work only: push under its own approval,
   branch CI, and deployment with its expand migration.
6. **Payment correction / reversal — Merged and CI-verified,
   not yet deployed.** Append-only reversal records are merged
   in `main` (`ca43dc3`; §4.10), and CI run `39649256109`
   passed including the db-upgrade job over the new migration.
   Release still requires staging environment setup, staging
   migration verification, live OTP verification, production
   Clerk configuration, and a tested backup/restore plan.
7. **Remaining hardening (audit items M1–M3) — Partially
   complete.** M1a bounded-list hardening is implemented and
   merged (PR #4): the pending-claim queue, per-membership
   payment/reversal/claim histories, and today's attendance are
   capped, with exact totals still derived from the central money
   funnel. Remaining: M1b (payment-status grouped aggregate for
   the members list) is not started — the sprint's list-filter fix
   (§4.13) still loads all tenant-scoped candidates before
   paginating; M2 request-scoped scope memoization is not
   started. M3a OTP rate-limiting hardening (per-IP buckets in
   shadow mode by default, issuance serialization, atomic verify
   attempts) is implemented on the APITxT branch — see §4.4; M3b
   items and any rate limiting beyond the OTP request path are not
   started. Failure logging does not yet cover the member
   create/update, attendance, settings, or onboarding actions.
   Two defense-in-depth gaps found in the sprint are **closed** in
   the 2026-11-27 pre-commit closure (§4.11): `updateMember`
   re-asserts entitlement and actor authority inside its
   transaction, and offer operations enforce OWNER-only at the
   service boundary. Residual, stated honestly: the entitlement
   re-read is a plain read through the transaction client, so a
   suspension committing after that read but before the transaction
   commits would not be observed; only the actor-lock ordering is
   provably serial. Minor review findings from the same pass:
   the payments-export "Reversed" column totals reversals over all
   time per payment, while the summary's daily revenue counts only
   in-range reversals (inconsistent scope — fix or document before
   pilot); the OTP-cleanup comment overstates concurrent-cleaner
   disjointness (overlapping selects are possible but harmless);
   report summary/exports load all in-range rows (unbounded within
   the 366-day cap — acceptable at pilot scale, revisit past ~500
   members / long ranges).
8. **Readiness probe — Implemented and merged.** `GET /api/ready`
   runs a single `SELECT 1` on the pooled client: 200 when the
   database answers, 503 with the shared database-unavailable
   body otherwise (PR #4). `/api/health` remains a liveness
   check only and does not test database reachability.
9. **PWA basics — Partially complete (sprint + Phase 14C, §4.14,
   §4.16).** Manifest, metadata, a placeholder SVG icon, and real
   192px/512px PNG icons (Slice 2, self-owned) exist; a service
   worker does not. Installability is still not verified end to
   end (no live install test) and any offline behavior is still
   open.
10. **Gym switcher — Not started (documented blocker, not
    attempted in the sprint).** Staff and claims surfaces resolve
    the actor's primary (earliest) gym only; members hold one
    gym-scoped session cookie at a time. The helpers for a chooser
    already exist (`requireOrganizationMembership`,
    `getUserMemberships`) but have no production caller. A safe
    slice needs decisions this sprint must not make alone: staff —
    where the last-chosen gym persists (session/cookie/URL) and
    what the default is after switching; member — re-OTP on switch
    vs one token per gym (with a per-gym revocation story, since
    logout today revokes only the current token). Both are
    authentication-architecture changes requiring human approval
    (repo AGENTS.md §22). The data model is left intact; no
    identity merge or transfer was attempted.
11. **Identity merge — Not started.** A person who is both staff and
    member temporarily has two user records by design (ADR 021).
12. **Owner dashboard — Done (sprint, §4.13).** The org home now
    renders at-a-glance metrics and a needs-attention section;
    reports live at `/app/org/reports` with CSV exports.
13. **SaaS billing/trial — Implemented on the branch, not merged.**
    Seven-day trial with one-trial enforcement per Clerk owner
    identity and verified phone, manual SaaS subscription payments,
    platform-admin controls, and entitlement enforcement (§4.11,
    plus the three sprint fixes and the pre-commit security
    closure: offer operations are OWNER-only at the service
    boundary, the frozen fixture updated intentionally). Payments
    are manual in V1 by design; a payment-gateway integration is
    future work.
14. **Documentation debt** — ADR 023 (staff management) and ADR 024
    (payment claims) are not written; ADR 013 and ADR 017 remain
    Proposed although their patterns are implemented.
15. **Dependency audit — unmeasured, not zero (sprint).** `npm
    audit` fails in this VM (403 from the registry policy), so no
    severity counts could be produced. Lockfile versions verified
    locally: Next 16.4.5, Prisma 7.10.1, `source-map-js` 1.2.2,
    `fast-uri` 3.1.9, `eslint-config-next` 16.4.5 (not downgraded).
    Re-run `npm audit` on a machine with registry access before
    claiming any audit number; the Phase 3 lockfile change is now
    committed as `a4ada67` (2026-11-27).
16. **Member import — Not started.** Spec'd in UX spec §11.4; no
    backend exists. Not invented in this sprint.
17. **Expired member sessions accumulate.** `resolveMemberSession`
    revokes expired rows on access only; no cleanup exists (same
    class as the OTP-challenge gap fixed in §4.4). Needs a
    retention decision, not assumed.
18. **Phase 14C integration — committed, not merged or deployed.**
    The four UI commits (§4.16) exist only on the local
    `integration/phase14c-slice4-member-experience` branch; the
    deploy branch (`integration/apitxt-member-otp`) is at `a4ada67`
    and does not include them, and none of the slice branches is
    pushed. Staging cannot show the new UI until the chain is
    merged into the deploy branch (a fast-forward) and pushed.
    The deployment runbook records the integration sequence
    (`docs/deployment-runbook.md` §3).

# 9. Known limitations (accepted, recorded)

- Membership selection everywhere keys off the latest membership by
  `createdAt`; rows created in the same transaction with identical
  timestamps have no further tie-break (no product flow creates
  them).
- A claim stays attached to the membership that was current at
  submission; after a future renewal the member's summary moves to
  the new membership while older claims remain in history.
- The member detail page reflects claim decisions on next load
  rather than via targeted cache revalidation (a deliberate
  consequence of the trusted-revalidation rule in §4.7).
- An idempotency token does not survive a hard page reload: a fresh
  form mount mints a fresh token, so a lost response followed by a
  reload and resubmission can still create a second payment. This
  is a deliberate boundary (a persisted token could be replayed
  against an unrelated payment); the duplicate is visible in the
  member's payment history, and the H2 check-first message covers
  the same-mount ambiguous case.
- Member-creation duplicate protection depends on a locking
  convention: the duplicate-phone check is serialized by the
  `member-decision:<gym>:<phone>` advisory lock, which every
  member-creating path must take (today both do — join-request
  approval and staff member creation). A future member-creating
  path that skipped the lock would reopen the concurrent-
  duplicate race the in-transaction check now prevents.
- The production build fails locally without Clerk keys
  (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` are
  validated at module load). This is pre-existing and known, not
  a sprint regression: `.env.local` holds only `DATABASE_URL` +
  `APP_URL`. The build passes with placeholder keys (sprint §6)
  and in CI with real test-mode keys.
- `npm audit` severity counts are unavailable from this VM
  (registry 403); no audit number in this document should be read
  as a clean bill of health.
- The 60 OTP requests/IP/hour ceiling is a candidate, not
  production-calibrated, and stays in `shadow` mode until staging
  observations validate it (including Railway's forwarded-header
  behavior, still unverified).
- A VERIFIED OTP challenge carries no record of the intent it was
  issued under (§4.9); the consuming endpoints' own revalidation
  is the control, and challenge purpose-binding is deliberately
  not implemented.
- CI runs on Node 20; GitHub has announced runner changes for
  Node 20 actions (informational annotation on current runs, no
  failures).

# 10. Next steps (each requires its own approval)

1. The sprint (`efcf025`) and Phase 3 (`a4ada67`) are committed.
   Next: push the Phase 14C chain and merge it into the deploy
   branch (`integration/apitxt-member-otp`, fast-forward), push
   that branch, then PR #9 CI, merge, and staging deploy. Each
   step needs its own approval.
2. Settle the Railway discrepancy with the 6 dashboard checks in
   `docs/deployment-runbook.md` §7; add Clerk dev keys to Railway
   variables; set `prisma migrate deploy` as the pre-deploy
   command; provision `MEMBER_OTP_HMAC_SECRET` +
   `RATE_LIMIT_HASH_SECRET`; deploy the branch to staging and run
   the runbook smoke tests.
3. Perform one authorized live APITxT OTP round-trip per
   `docs/otp-apitxt-activation.md` (add credits first; confirm the
   account's default SMS route in writing); observe shadow-mode IP
   rate-limit data before considering `enforce`.
4. Execute the first `pg_dump` + restore drill against staging
   per `docs/backup-restore-runbook.md`; verify Railway
   managed-backup/PITR plan-gating against the $5 budget target.
5. Decide the multi-gym switching design (§8 item 10) before any
   chooser implementation; decide the member-session retention
   rule (§8 item 17).
6. Provision the production Clerk instance and domain when ready;
   re-run `npm audit` on a machine with registry access.
7. Write ADR 023 and ADR 024; refresh this document again after
   the deployment decision lands (this revision is the Phase 14C
   Slice 6 refresh).
