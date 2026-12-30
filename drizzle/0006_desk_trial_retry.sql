ALTER TABLE desk_sessions ADD COLUMN trial_retry INTEGER NOT NULL DEFAULT 0 CHECK(trial_retry = 0 OR (trial = 1 AND trial_retry = 1));
--> statement-breakpoint
-- Only the previously issued, already redeemed acceptance session. No new
-- invitation receives a retry and no daily usage record is removed.
UPDATE desk_sessions SET trial_retry=1 WHERE trial=1 AND browser IS NOT NULL;
