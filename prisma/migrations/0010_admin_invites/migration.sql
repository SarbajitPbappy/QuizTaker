-- AlterTable
ALTER TABLE "Admin" ADD COLUMN     "acceptedAt" TIMESTAMP(3),
ADD COLUMN     "invitedById" TEXT;

-- CreateTable
CREATE TABLE "AdminToken" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AdminToken_adminId_purpose_idx" ON "AdminToken"("adminId", "purpose");

-- AddForeignKey
ALTER TABLE "AdminToken" ADD CONSTRAINT "AdminToken_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "Admin"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Every admin that exists today has already been able to log in: mark them as accepted.
UPDATE "Admin" SET "acceptedAt" = "createdAt" WHERE "acceptedAt" IS NULL;

-- Codes are sensitive: on Supabase this table must never be readable through its public API
-- (harmless on any other PostgreSQL; the app connects as the table owner, which is not affected).
ALTER TABLE "AdminToken" ENABLE ROW LEVEL SECURITY;
