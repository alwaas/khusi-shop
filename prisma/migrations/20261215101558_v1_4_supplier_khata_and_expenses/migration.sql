-- CreateEnum
CREATE TYPE "SupplierLedgerEntryType" AS ENUM ('OPENING_BALANCE', 'PURCHASE', 'PAYMENT', 'PURCHASE_RETURN');

-- CreateEnum
CREATE TYPE "ExpenseCategory" AS ENUM ('RENT', 'ELECTRICITY', 'SALARY', 'COURIER', 'MAINTENANCE', 'TEA_SNACKS', 'OTHER');

-- AlterTable
ALTER TABLE "suppliers" ADD COLUMN     "currentBalancePaise" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "openingBalancePaise" BIGINT NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "supplier_ledger_entries" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "entryType" "SupplierLedgerEntryType" NOT NULL,
    "creditPaise" BIGINT NOT NULL DEFAULT 0,
    "debitPaise" BIGINT NOT NULL DEFAULT 0,
    "balanceAfterPaise" BIGINT NOT NULL,
    "paymentMode" "PaymentMode",
    "referenceNo" TEXT,
    "referenceType" TEXT NOT NULL,
    "referenceId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_expenses" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "category" "ExpenseCategory" NOT NULL DEFAULT 'OTHER',
    "amountPaise" BIGINT NOT NULL,
    "paymentMode" "PaymentMode" NOT NULL DEFAULT 'CASH',
    "description" TEXT NOT NULL,
    "referenceNo" TEXT,
    "expenseDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idempotencyKey" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "supplier_ledger_entries_idempotencyKey_key" ON "supplier_ledger_entries"("idempotencyKey");

-- CreateIndex
CREATE INDEX "supplier_ledger_entries_branchId_supplierId_createdAt_idx" ON "supplier_ledger_entries"("branchId", "supplierId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "shop_expenses_idempotencyKey_key" ON "shop_expenses"("idempotencyKey");

-- CreateIndex
CREATE INDEX "shop_expenses_branchId_expenseDate_idx" ON "shop_expenses"("branchId", "expenseDate");

-- AddForeignKey
ALTER TABLE "supplier_ledger_entries" ADD CONSTRAINT "supplier_ledger_entries_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_ledger_entries" ADD CONSTRAINT "supplier_ledger_entries_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_ledger_entries" ADD CONSTRAINT "supplier_ledger_entries_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_expenses" ADD CONSTRAINT "shop_expenses_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_expenses" ADD CONSTRAINT "shop_expenses_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill supplier ledger entries from historical purchases
INSERT INTO "supplier_ledger_entries" (
  "id", "branchId", "supplierId", "entryType", "creditPaise", "debitPaise",
  "balanceAfterPaise", "referenceType", "referenceId", "description",
  "idempotencyKey", "createdByUserId", "createdAt"
)
SELECT
  'sle-bf-' || p."id",
  p."branchId",
  p."supplierId",
  'PURCHASE'::"SupplierLedgerEntryType",
  p."grandTotalPaise",
  0,
  SUM(p."grandTotalPaise") OVER (PARTITION BY p."supplierId" ORDER BY p."purchaseDate", p."id"),
  'PURCHASE',
  p."id",
  'Purchase Invoice ' || p."supplierInvNo",
  'pur-sle-' || p."id",
  p."createdByUserId",
  p."createdAt"
FROM "purchases" p;

UPDATE "suppliers" s
SET "currentBalancePaise" = COALESCE((
  SELECT SUM(sle."creditPaise" - sle."debitPaise")
  FROM "supplier_ledger_entries" sle
  WHERE sle."supplierId" = s."id"
), 0);
