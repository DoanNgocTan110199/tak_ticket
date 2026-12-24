-- RBAC-5: credential riêng từng trạm/làn (chỉ lưu hash token)
CREATE TABLE "StationCredential" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "siteId" TEXT,
    "laneId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastUsedAt" DATETIME,
    "revokedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "StationCredential_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "StationCredential_tokenHash_key" ON "StationCredential"("tokenHash");
CREATE INDEX "StationCredential_siteId_idx" ON "StationCredential"("siteId");
CREATE INDEX "StationCredential_laneId_idx" ON "StationCredential"("laneId");
