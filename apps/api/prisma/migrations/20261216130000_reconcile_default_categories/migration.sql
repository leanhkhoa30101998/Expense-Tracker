BEGIN;

ALTER TABLE "Category" ADD COLUMN "defaultKey" TEXT;
LOCK TABLE "Transaction", "IdempotencyRecord" IN SHARE ROW EXCLUSIVE MODE;

-- Legacy rows had no provenance marker. Match only the original seed configuration.
WITH defaults(type, name, icon, position) AS (VALUES
  ('EXPENSE', 'Ăn uống', 'utensils', 0),
  ('EXPENSE', 'Đi lại', 'car', 1),
  ('EXPENSE', 'Mua sắm', 'shopping-bag', 2),
  ('EXPENSE', 'Bia', 'beer', 3),
  ('EXPENSE', 'Cà phê', 'coffee', 4),
  ('EXPENSE', 'Cân đối', 'scale', 5),
  ('EXPENSE', 'Điện-Gas-Internet', 'plug-zap', 6),
  ('EXPENSE', 'Giải trí', 'gamepad-2', 7),
  ('EXPENSE', 'Nhà cửa', 'house', 8),
  ('EXPENSE', 'Du lịch', 'plane', 9),
  ('EXPENSE', 'Sức khoẻ', 'heart-pulse', 10),
  ('EXPENSE', 'Thể thao', 'dumbbell', 11),
  ('EXPENSE', 'Sự kiện', 'party-popper', 12),
  ('EXPENSE', 'Spa', 'sparkles', 13),
  ('EXPENSE', 'Đầu tư', 'trending-up', 14),
  ('EXPENSE', 'Khác', 'ellipsis', 15),
  ('INCOME', 'Lương', 'banknote', 0),
  ('INCOME', 'Thưởng', 'gift', 1),
  ('INCOME', 'Phụ cấp', 'hand-coins', 2),
  ('INCOME', 'Lãi đầu tư', 'piggy-bank', 3),
  ('INCOME', 'Thu khác', 'circle-plus', 4)
)
UPDATE "Category" c SET "defaultKey" = d.type || ':' || d.position
FROM defaults d
WHERE c.type = d.type::"TxType" AND c.name = d.name AND c.icon = d.icon
  AND c."sortOrder" = d.position AND c.color IS NULL;

CREATE FUNCTION reconcile_default_categories(target_ledger TEXT) RETURNS void LANGUAGE SQL AS $$
  WITH ranked AS (
    SELECT id, "ledgerId", first_value(id) OVER (
      PARTITION BY "ledgerId", "defaultKey", type, name, icon, color
      ORDER BY ("copiedFromId" IS NOT NULL), id
    ) AS canonical_id
    FROM "Category"
    WHERE "ledgerId" IS NOT NULL AND "defaultKey" IS NOT NULL AND "archivedAt" IS NULL
      AND (target_ledger IS NULL OR "ledgerId" = target_ledger)
  ), duplicates AS (
    SELECT * FROM ranked WHERE id <> canonical_id
  ), moved AS (
    UPDATE "Transaction" t SET "categoryId" = d.canonical_id
    FROM duplicates d WHERE t."ledgerId" = d."ledgerId" AND t."categoryId" = d.id
  ), blocked AS (
    UPDATE "IdempotencyRecord" r SET "replayBlockedAt" = CURRENT_TIMESTAMP
    FROM duplicates d WHERE r."ledgerId" = d."ledgerId" AND r."responseBody" ->> 'categoryId' = d.id
      AND r."replayBlockedAt" IS NULL
  )
  UPDATE "Category" c SET "archivedAt" = CURRENT_TIMESTAMP
  FROM duplicates d WHERE c.id = d.id;
$$;

SELECT reconcile_default_categories(NULL);

COMMIT;
