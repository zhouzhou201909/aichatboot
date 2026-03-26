CREATE TABLE IF NOT EXISTS "daily_image_generation_usages" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "usageDate" TEXT NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "daily_image_generation_usages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "daily_image_generation_usages_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "daily_image_generation_usages_userId_usageDate_key"
ON "daily_image_generation_usages"("userId", "usageDate");
