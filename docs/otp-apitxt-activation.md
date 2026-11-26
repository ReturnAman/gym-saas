# APITxT OTP activation — final procedure

This is the exact procedure to turn on real SMS delivery for member
sign-in. Everything before this point is done: the integration code,
the mock tests, and the local database checks are complete. Nothing
in this document sends an SMS or spends wallet credit by itself.
Every step that costs money or sends a message says so, and needs
the owner's go-ahead first.

Status: **implementation-ready, not yet activated.** No live OTP
round-trip has ever run. Do not treat member sign-in as verified
until the test in step 5 passes.

## 0. What is already true

- The app generates the six-digit OTP itself and verifies it locally
  against a stored HMAC-SHA256 digest. APITxT only delivers the
  message. There is no provider verification call.
- The provider contract, as inspected live on the APITxT OTP API page
  on 2026-11-08: `POST https://apitxt.com/api/sendOTP`, form-encoded
  body, `authkey` + `mobile` (Indian number with country code, no
  `+`, e.g. `919876543210`) + `otp` (caller-generated, required) +
  `channel=sms` + `country=91`. No `template_id` is sent; the
  account's configured default SMS OTP route is used.
- Provider rate limit: max 3 OTPs per mobile per minute. The app's
  own limits are stricter (30-second resend cooldown, 5 per phone
  per hour, 100 per gym per hour), so the app never trips the
  provider limit through normal use.
- Support quoted ₹0.30 per OTP, with failed deliveries auto-refunded.
  The wallet is debited per send request, not per delivered message.
  Actual debits and refunds have not been checked through a live
  delivery test yet.
- If anything is unconfigured, OTP fails closed: the request route
  returns 503 `OTP_UNAVAILABLE` and no SMS is sent. The HMAC secret
  is validated before any send, so a message is never dispatched
  that the app could not verify later.

## 1. Where the key is configured

Local development: `.env.local` in the repo root (gitignored, never
committed). Staging: the Railway project environment variables for
the staging service. Production: the production environment only,
never copied from staging.

The three variables that matter for OTP:

| Variable | What it is | Required when |
| --- | --- | --- |
| `APITXT_API_KEY` | APITxT API key (the "Dev" key on the account, or a new key made for this app) | Member OTP is used |
| `MEMBER_OTP_HMAC_SECRET` | App-only secret for the OTP digest, at least 32 bytes. Independent of the APITxT key and the Clerk secret. Generate with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` | Member OTP is used |
| `RATE_LIMIT_HASH_SECRET` | App-only secret for hashing client IPs into rate-limit bucket keys, at least 32 bytes. Generate the same way | IP rate limiting is `shadow` (counting skipped without it) or `enforce` (requests fail closed without it) |
| `RATE_LIMIT_IP_MODE` | `off` / `shadow` / `enforce`. Default is `shadow` | Optional; leave unset for the default |

Rules that apply to all four:

- Server-side only. None of them is ever read by browser code.
- Never print a value in a log, a terminal transcript, a screenshot,
  or a report. When checking that a variable is set, check only
  presence and length, never the value.
- If a value is ever exposed, treat it as compromised and rotate it:
  make a new key/secret, replace it everywhere, restart the app.
- `MEMBER_OTP_HMAC_SECRET` must never change on a live database:
  changing it invalidates every outstanding challenge digest, so
  codes already sent stop verifying. Pick it once and keep it.

## 2. Before sending anything: verify the provider configuration

Do these in the APITxT dashboard, signed in as the account owner.
Last inspected 2026-11-05/08 — re-check live, do not trust these
numbers:

1. Wallet balance is above zero (it was ₹10.00 at last inspection).
   One test SMS costs about ₹0.30.
2. The API key to use is Active. At last inspection there was one
   key, named "Dev", with "Any IP Allowed".
3. The account's default SMS OTP route is configured for the route
   the owner selected (no-DLT route). This is the one open item from
   the earlier review: the dashboard showed no account-level default
   route/sender and no "OTP Without DLT" setting, empty SMS Templates
   and DLT Headers, and zero OTP Log records, while the homepage
   claims "100% DLT Compliant routing for India". If the dashboard
   still shows no default route, get written confirmation from APITxT
   support that sends without `template_id` deliver for this account
   before running the test SMS. Do not guess.
4. Note the OTP Logs page (empty at last inspection). You will check
   it again after the test SMS.

Then check the app side, without printing any secret:

1. `GET /api/ready` returns 200 (database reachable).
2. The staging deployment is running the commit that includes the
   OTP integration (branch `integration/apitxt-member-otp`, PR #9,
   or whatever commit is merged by the time you run this).
3. The three secrets above are set in the staging environment.
   Presence only — for example, confirm the variable names exist in
   the Railway variables list.

## 3. The one authorized test SMS

Owner approval is required first. One test only, to a phone the
owner controls, for a gym the owner controls:

1. Open the staging member sign-in page for a real gym (the QR or
   the gym's sign-in link), enter the owner's own test phone number
   (a number that already has a member record at that gym, so the
   link-path eligibility rule applies), and request a code.
2. Confirm the SMS arrives on the phone. Note the time.
3. Enter the code in the app and confirm sign-in succeeds: the
   member home page loads and the session is gym-scoped.
4. Confirm in the APITxT dashboard OTP Logs that the send appears,
   and confirm the wallet was debited by about ₹0.30 for that one
   send.
5. Confirm on the app side that the challenge row moved
   PENDING → VERIFIED → consumed (linking sets `consumed_at`). Check
   only statuses and counts in the database, never OTP values:
   `SELECT status, consumed_at IS NOT NULL AS consumed FROM
   member_otp_challenges WHERE organization_id = '<gym id>' ORDER BY
   created_at DESC LIMIT 5;` — no code, digest, or phone number needs
   to appear in this check beyond the gym id you already know.
6. Confirm a second sign-in with the same code fails (single-use):
   request a fresh code instead and verify that one works.

If the SMS does not arrive within a couple of minutes:

- Check the APITxT OTP Logs first: a logged rejection or a missing
  entry points at the account/route configuration (step 2.3), not
  at the app.
- Check the app logs for the `otp:request` boundary: a 503
  `OTP_UNAVAILABLE` means the provider was unreachable, rejected
  the request, or is unconfigured. The app never logs the OTP, the
  key, or the provider's raw response, so the log line will not say
  why the provider refused — that detail lives in the APITxT
  dashboard and support.
- Do not hammer the resend button. The 30-second cooldown and the
  5-per-hour cap apply, and every accepted send is charged.

## 4. What "working" means

All of these must hold before member OTP is called verified:

- The test SMS arrives, the code verifies, the member session is
  created, and the same code cannot be reused.
- The APITxT OTP Log shows the send and the wallet debit matches
  one send.
- A wrong code is rejected with the same generic message as an
  expired code (no information leak).
- The app's own limits still hold: a second request within 30
  seconds returns the same response shape without sending another
  SMS.

## 5. How to disable the provider safely

If delivery fails or the provider must be turned off:

1. Remove `APITXT_API_KEY` from the environment (staging or
   production, whichever is affected) and restart/redeploy the app.
   That is the whole switch. With the key absent, the provider
   throws `NOT_CONFIGURED`, the route returns 503
   `OTP_UNAVAILABLE`, and no SMS is attempted. Everything else in
   the app keeps working: owner/staff sign-in, the dashboard, and
   all staff flows are unaffected.
2. Optionally set `RATE_LIMIT_IP_MODE=off` to stop IP bucket
   counting as well. Not required for disabling SMS.
3. Do not delete `MEMBER_OTP_HMAC_SECRET` or
   `RATE_LIMIT_HASH_SECRET` when disabling: removing the HMAC secret
   only changes the failure from "provider unconfigured" to the same
   503, and changing it later would invalidate outstanding digests.
   Leave both in place.
4. Outstanding challenges expire on their own after 5 minutes.
   Expired and superseded challenge rows older than 7 days are
   deleted automatically by the opportunistic cleanup that rides OTP
   requests (`OTP_CHALLENGE_RETENTION_DAYS = 7`,
   `cleanupExpiredOtpChallenges` in `src/lib/server/otp-service.ts`).
   No manual database cleanup is needed.
5. If the key may have leaked while delivery was failing, rotate it
   in the APITxT dashboard and update the environment variable
   before re-enabling.

## 6. Known limits at activation time

- The per-IP ceiling (60 OTP requests per IP per hour, across all
  gyms) is a candidate value, not production-calibrated. It runs in
  `shadow` mode by default: exceedances are counted and logged but
  never block. Validate against shadow observations on staging
  before switching `RATE_LIMIT_IP_MODE` to `enforce`, and confirm
  Railway's forwarded-header behaviour matches the single-trusted-
  proxy assumption documented in `src/lib/server/client-ip.ts`
  (only the last `x-forwarded-for` hop is trusted).
- The IP ceiling counts requests, not deliveries. Challenge-row
  counts are accepted sends, not delivered messages and not rupee
  spend — never report them as money.
- Issuing an OTP holds one database connection for up to the
  provider's 10-second timeout (pool max is 8 per instance). Under
  a flood this can saturate the pool; the per-phone/per-gym caps
  and the IP ceiling are the mitigation. There is deliberately no
  hard global OTP cap (it would be a platform-wide denial-of-service
  switch).
- Member sessions are gym-scoped with no gym switcher yet: a member
  of two gyms signs in separately per gym. That is unchanged by
  activation.
