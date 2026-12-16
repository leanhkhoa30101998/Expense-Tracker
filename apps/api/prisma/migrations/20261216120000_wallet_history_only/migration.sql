ALTER TABLE "Wallet" ADD COLUMN "historyOnly" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Wallet" ADD CONSTRAINT "Wallet_history_only_archived"
  CHECK (NOT "historyOnly" OR ("archivedAt" IS NOT NULL AND "initialBalance" = 0));
