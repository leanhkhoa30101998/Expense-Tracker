BEGIN;

LOCK TABLE "User", "Ledger", "Membership", "Wallet", "Category", "Transaction", "Transfer", "IdempotencyRecord"
    IN SHARE ROW EXCLUSIVE MODE;

INSERT INTO "Ledger" ("id", "createdAt")
SELECT 'legacy_' || u.id, u."createdAt" FROM "User" u
WHERE NOT EXISTS (SELECT 1 FROM "Membership" m WHERE m."userId" = u.id AND m."leftAt" IS NULL)
ON CONFLICT (id) DO NOTHING;

INSERT INTO "Membership" ("id", "userId", "ledgerId", "joinedAt")
SELECT 'legacy_' || u.id, u.id, 'legacy_' || u.id, u."createdAt" FROM "User" u
WHERE NOT EXISTS (SELECT 1 FROM "Membership" m WHERE m."userId" = u.id AND m."leftAt" IS NULL);

-- During the v1 rollout window, assign new rows the owner's active ledger.
CREATE FUNCTION provision_initial_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO "Ledger" ("id", "createdAt") VALUES ('legacy_' || NEW.id, NEW."createdAt");
    INSERT INTO "Membership" ("id", "userId", "ledgerId", "joinedAt")
    VALUES ('legacy_' || NEW.id, NEW.id, 'legacy_' || NEW.id, NEW."createdAt");
    RETURN NEW;
END;
$$;

CREATE TRIGGER "User_provision_initial_ledger" AFTER INSERT ON "User"
FOR EACH ROW EXECUTE FUNCTION provision_initial_ledger();

CREATE FUNCTION assign_ledger_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."ledgerId" IS NULL THEN
        SELECT "ledgerId" INTO NEW."ledgerId" FROM "Membership"
        WHERE "userId" = NEW."ownerId" AND "leftAt" IS NULL;
        IF NOT FOUND THEN
            RAISE foreign_key_violation USING MESSAGE = 'Owner has no active ledger membership';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION assign_financial_author() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW."createdById" := COALESCE(NEW."createdById", NEW."ownerId");
    RETURN NEW;
END;
$$;

UPDATE "Wallet" t SET "ledgerId" = m."ledgerId" FROM "Membership" m
WHERE t."ledgerId" IS NULL AND m."userId" = t."ownerId" AND m."leftAt" IS NULL;
CREATE TRIGGER "Wallet_assign_ledger_scope" BEFORE INSERT ON "Wallet"
FOR EACH ROW EXECUTE FUNCTION assign_ledger_scope();
ALTER TABLE "Wallet" ADD CONSTRAINT "Wallet_scope_required" CHECK ("ledgerId" IS NOT NULL);

UPDATE "Category" t SET "ledgerId" = m."ledgerId" FROM "Membership" m
WHERE t."ledgerId" IS NULL AND m."userId" = t."ownerId" AND m."leftAt" IS NULL;
CREATE TRIGGER "Category_assign_ledger_scope" BEFORE INSERT ON "Category"
FOR EACH ROW EXECUTE FUNCTION assign_ledger_scope();
ALTER TABLE "Category" ADD CONSTRAINT "Category_scope_required" CHECK ("ledgerId" IS NOT NULL);

UPDATE "Transaction" t SET "ledgerId" = m."ledgerId" FROM "Membership" m
WHERE t."ledgerId" IS NULL AND m."userId" = t."ownerId" AND m."leftAt" IS NULL;
CREATE TRIGGER "Transaction_assign_ledger_scope" BEFORE INSERT ON "Transaction"
FOR EACH ROW EXECUTE FUNCTION assign_ledger_scope();
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_scope_required" CHECK ("ledgerId" IS NOT NULL);
UPDATE "Transaction" SET "createdById" = "ownerId" WHERE "createdById" IS NULL;
CREATE TRIGGER "Transaction_assign_author" BEFORE INSERT ON "Transaction"
FOR EACH ROW EXECUTE FUNCTION assign_financial_author();

UPDATE "Transfer" t SET "ledgerId" = m."ledgerId" FROM "Membership" m
WHERE t."ledgerId" IS NULL AND m."userId" = t."ownerId" AND m."leftAt" IS NULL;
CREATE TRIGGER "Transfer_assign_ledger_scope" BEFORE INSERT ON "Transfer"
FOR EACH ROW EXECUTE FUNCTION assign_ledger_scope();
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_scope_required" CHECK ("ledgerId" IS NOT NULL);
UPDATE "Transfer" SET "createdById" = "ownerId" WHERE "createdById" IS NULL;
CREATE TRIGGER "Transfer_assign_author" BEFORE INSERT ON "Transfer"
FOR EACH ROW EXECUTE FUNCTION assign_financial_author();

UPDATE "IdempotencyRecord" t SET "ledgerId" = m."ledgerId" FROM "Membership" m
WHERE t."ledgerId" IS NULL AND m."userId" = t."ownerId" AND m."leftAt" IS NULL;
CREATE TRIGGER "IdempotencyRecord_assign_ledger_scope" BEFORE INSERT ON "IdempotencyRecord"
FOR EACH ROW EXECUTE FUNCTION assign_ledger_scope();
ALTER TABLE "IdempotencyRecord" ADD CONSTRAINT "IdempotencyRecord_scope_required" CHECK ("ledgerId" IS NOT NULL);

CREATE UNIQUE INDEX "Wallet_ledgerId_id_key" ON "Wallet" ("ledgerId", "id");
CREATE UNIQUE INDEX "Category_ledgerId_id_type_key" ON "Category" ("ledgerId", "id", "type");

ALTER TABLE "Transaction" DROP CONSTRAINT "Transaction_ownerId_walletId_fkey";
ALTER TABLE "Transaction" DROP CONSTRAINT "Transaction_ownerId_categoryId_type_fkey";
ALTER TABLE "Transfer" DROP CONSTRAINT "Transfer_ownerId_fromWalletId_fkey";
ALTER TABLE "Transfer" DROP CONSTRAINT "Transfer_ownerId_toWalletId_fkey";

ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_ledgerId_walletId_fkey"
    FOREIGN KEY ("ledgerId", "walletId") REFERENCES "Wallet" ("ledgerId", "id")
    ON DELETE RESTRICT ON UPDATE NO ACTION DEFERRABLE INITIALLY IMMEDIATE;
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_ledgerId_categoryId_type_fkey"
    FOREIGN KEY ("ledgerId", "categoryId", "type") REFERENCES "Category" ("ledgerId", "id", "type")
    ON DELETE RESTRICT ON UPDATE NO ACTION DEFERRABLE INITIALLY IMMEDIATE;
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_ledgerId_fromWalletId_fkey"
    FOREIGN KEY ("ledgerId", "fromWalletId") REFERENCES "Wallet" ("ledgerId", "id")
    ON DELETE RESTRICT ON UPDATE NO ACTION DEFERRABLE INITIALLY IMMEDIATE;
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_ledgerId_toWalletId_fkey"
    FOREIGN KEY ("ledgerId", "toWalletId") REFERENCES "Wallet" ("ledgerId", "id")
    ON DELETE RESTRICT ON UPDATE NO ACTION DEFERRABLE INITIALLY IMMEDIATE;

DROP INDEX "IdempotencyRecord_ownerId_operation_key_key";
CREATE UNIQUE INDEX "IdempotencyRecord_ledgerId_ownerId_operation_key_key"
    ON "IdempotencyRecord" ("ledgerId", "ownerId", "operation", "key");

COMMIT;
