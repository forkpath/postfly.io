CREATE TABLE "public"."video_site_rule" (
    "site" TEXT NOT NULL,
    "hosts" TEXT[],
    "pages" TEXT[],
    "player" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "video_site_rule_pkey" PRIMARY KEY ("site")
);
