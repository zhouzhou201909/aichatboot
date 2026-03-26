CREATE TABLE IF NOT EXISTS "carousel_configs" (
  "key" TEXT NOT NULL,
  "designWidth" INTEGER NOT NULL DEFAULT 1600,
  "designHeight" INTEGER NOT NULL DEFAULT 320,
  "autoplayMs" INTEGER NOT NULL DEFAULT 5000,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "carousel_configs_pkey" PRIMARY KEY ("key")
);

INSERT INTO "carousel_configs" ("key", "designWidth", "designHeight", "autoplayMs", "createdAt", "updatedAt")
VALUES ('home', 1600, 320, 5000, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

CREATE TABLE IF NOT EXISTS "carousel_slides" (
  "id" TEXT NOT NULL,
  "configKey" TEXT NOT NULL DEFAULT 'home',
  "imageName" TEXT NOT NULL,
  "imageData" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "carousel_slides_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "carousel_slides_configKey_fkey" FOREIGN KEY ("configKey") REFERENCES "carousel_configs" ("key") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "carousel_slides_configKey_sortOrder_idx"
ON "carousel_slides" ("configKey", "sortOrder");
