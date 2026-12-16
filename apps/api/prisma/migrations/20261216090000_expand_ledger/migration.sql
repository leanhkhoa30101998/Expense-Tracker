BEGIN;

CREATE TABLE "Ledger" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "Membership" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "ledgerId" TEXT NOT NULL REFERENCES "Ledger" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMP(3)
);

CREATE UNIQUE INDEX "Membership_active_user_key" ON "Membership" ("userId") WHERE "leftAt" IS NULL;
CREATE INDEX "Membership_ledgerId_leftAt_idx" ON "Membership" ("ledgerId", "leftAt");

-- Expand without changing v1 write payloads. Cutover must backfill intervening v1 writes.
LOCK TABLE "User", "Wallet", "Category", "Transaction", "Transfer", "IdempotencyRecord"
    IN SHARE ROW EXCLUSIVE MODE;

INSERT INTO "Ledger" ("id", "createdAt")
SELECT 'legacy_' || "id", "createdAt" FROM "User";

INSERT INTO "Membership" ("id", "userId", "ledgerId", "joinedAt")
SELECT 'legacy_' || "id", "id", 'legacy_' || "id", "createdAt" FROM "User";

ALTER TABLE "Wallet" ADD COLUMN "ledgerId" TEXT REFERENCES "Ledger" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
UPDATE "Wallet" SET "ledgerId" = 'legacy_' || "ownerId";
CREATE INDEX "Wallet_ledgerId_idx" ON "Wallet" ("ledgerId");

ALTER TABLE "Category" ADD COLUMN "ledgerId" TEXT REFERENCES "Ledger" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
UPDATE "Category" SET "ledgerId" = 'legacy_' || "ownerId";
CREATE INDEX "Category_ledgerId_idx" ON "Category" ("ledgerId");

ALTER TABLE "Transaction" ADD COLUMN "ledgerId" TEXT REFERENCES "Ledger" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Transaction" ADD COLUMN "createdById" TEXT;
UPDATE "Transaction" SET "ledgerId" = 'legacy_' || "ownerId", "createdById" = "ownerId";
CREATE INDEX "Transaction_ledgerId_occurredOn_idx" ON "Transaction" ("ledgerId", "occurredOn");

ALTER TABLE "Transfer" ADD COLUMN "ledgerId" TEXT REFERENCES "Ledger" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Transfer" ADD COLUMN "createdById" TEXT;
UPDATE "Transfer" SET "ledgerId" = 'legacy_' || "ownerId", "createdById" = "ownerId";
CREATE INDEX "Transfer_ledgerId_occurredOn_idx" ON "Transfer" ("ledgerId", "occurredOn");

ALTER TABLE "IdempotencyRecord" ADD COLUMN "ledgerId" TEXT REFERENCES "Ledger" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
UPDATE "IdempotencyRecord" SET "ledgerId" = 'legacy_' || "ownerId";
CREATE INDEX "IdempotencyRecord_ledgerId_idx" ON "IdempotencyRecord" ("ledgerId");

COMMIT;
