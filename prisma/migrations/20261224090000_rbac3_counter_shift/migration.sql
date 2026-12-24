-- RBAC-3: Counter + Shift + gắn đơn với quầy/ca (cột nullable, đơn cũ giữ nguyên)
CREATE TABLE "Counter" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "siteId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Counter_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Counter_siteId_code_key" ON "Counter"("siteId", "code");
CREATE INDEX "Counter_siteId_idx" ON "Counter"("siteId");

CREATE TABLE "Shift" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "counterId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "cashierId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "openingCash" INTEGER NOT NULL DEFAULT 0,
    "expectedCash" INTEGER,
    "countedCash" INTEGER,
    "cashDiff" INTEGER,
    "qrTotal" INTEGER,
    "note" TEXT,
    "openedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" DATETIME,
    CONSTRAINT "Shift_counterId_fkey" FOREIGN KEY ("counterId") REFERENCES "Counter" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Shift_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Shift_cashierId_fkey" FOREIGN KEY ("cashierId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "Shift_cashierId_status_idx" ON "Shift"("cashierId", "status");
CREATE INDEX "Shift_siteId_openedAt_idx" ON "Shift"("siteId", "openedAt");

ALTER TABLE "Order" ADD COLUMN "counterId" TEXT REFERENCES "Counter" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Order" ADD COLUMN "shiftId" TEXT REFERENCES "Shift" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
