-- The security news moved to the Chat app on 2026-12-05. intel_items held no row then, so nothing was moved;
-- the database is backed up before the deploy that runs this migration.
DROP TABLE "intel_items" CASCADE;
