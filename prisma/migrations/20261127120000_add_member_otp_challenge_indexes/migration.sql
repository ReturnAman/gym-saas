-- Member OTP challenge indexes (Agent C sprint): serve the per-gym hourly
-- issuance count (organization_id, created_at) and the expired-challenge
-- cleanup delete (created_at). The existing
-- (organization_id, phone_number, created_at) index cannot serve either:
-- phone_number sits between the two columns in the first query, and the
-- cleanup delete filters on created_at alone. Additive only — no data
-- change, no constraint change.
CREATE INDEX "member_otp_challenges_organization_id_created_at_idx" ON "member_otp_challenges"("organization_id", "created_at");
CREATE INDEX "member_otp_challenges_created_at_idx" ON "member_otp_challenges"("created_at");
