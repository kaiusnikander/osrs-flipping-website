-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Item" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "buyPrice" INTEGER NOT NULL,
    "sellPrice" INTEGER NOT NULL,
    "volume" INTEGER NOT NULL,
    "buyLimit" INTEGER NOT NULL DEFAULT 0,
    "members" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_Item" ("buyPrice", "createdAt", "id", "name", "sellPrice", "updatedAt", "volume") SELECT "buyPrice", "createdAt", "id", "name", "sellPrice", "updatedAt", "volume" FROM "Item";
DROP TABLE "Item";
ALTER TABLE "new_Item" RENAME TO "Item";
CREATE INDEX "Item_sellPrice_idx" ON "Item"("sellPrice");
CREATE INDEX "Item_volume_idx" ON "Item"("volume");
CREATE INDEX "Item_members_idx" ON "Item"("members");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
