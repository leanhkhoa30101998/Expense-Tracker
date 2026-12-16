BEGIN;

ALTER TABLE "Ledger" ADD COLUMN "requiresWriteScope" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "IdempotencyRecord" ADD COLUMN "replayBlockedAt" TIMESTAMP(3);
ALTER TABLE "Wallet" ADD COLUMN "copiedFromId" TEXT;
ALTER TABLE "Category" ADD COLUMN "copiedFromId" TEXT;

DROP INDEX "Wallet_ownerId_name_key";
CREATE UNIQUE INDEX "Wallet_ownerId_name_key"
    ON "Wallet" ("ownerId", "name") WHERE "copiedFromId" IS NULL;
DROP INDEX "Category_ownerId_type_name_key";
CREATE UNIQUE INDEX "Category_ownerId_type_name_key"
    ON "Category" ("ownerId", "type", "name") WHERE "copiedFromId" IS NULL;

CREATE TABLE "LedgerInvitation" (
    "id" TEXT PRIMARY KEY,
    "ledgerId" TEXT NOT NULL REFERENCES "Ledger" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "issuerMembershipId" TEXT NOT NULL REFERENCES "Membership" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "acceptedMembershipId" TEXT
);
CREATE UNIQUE INDEX "LedgerInvitation_tokenHash_key" ON "LedgerInvitation" ("tokenHash");
CREATE INDEX "LedgerInvitation_issuerMembershipId_createdAt_idx"
    ON "LedgerInvitation" ("issuerMembershipId", "createdAt");

COMMIT;