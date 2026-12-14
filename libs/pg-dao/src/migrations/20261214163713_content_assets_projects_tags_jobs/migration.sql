-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "content";

-- CreateEnum
CREATE TYPE "content"."asset_type" AS ENUM ('image', 'video', 'audio', 'doc');

-- CreateEnum
CREATE TYPE "content"."asset_source" AS ENUM ('upload', 'extension', 'share', 'capture', 'feed');

-- CreateEnum
CREATE TYPE "content"."asset_status" AS ENUM ('processing', 'ready', 'failed');

-- CreateEnum
CREATE TYPE "content"."asset_version_kind" AS ENUM ('original', 'rendition', 'derived');

-- CreateEnum
CREATE TYPE "content"."job_status" AS ENUM ('queued', 'running', 'succeeded', 'failed', 'canceled');

-- CreateTable
CREATE TABLE "content"."project" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content"."tag" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content"."asset" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "type" "content"."asset_type" NOT NULL,
    "title" TEXT NOT NULL,
    "project_id" TEXT,
    "source" "content"."asset_source" NOT NULL DEFAULT 'upload',
    "source_url" TEXT,
    "status" "content"."asset_status" NOT NULL DEFAULT 'processing',
    "mime" TEXT NOT NULL,
    "size_bytes" BIGINT NOT NULL,
    "duration_ms" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content"."asset_version" (
    "id" TEXT NOT NULL,
    "asset_id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" "content"."asset_version_kind" NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size_bytes" BIGINT NOT NULL,
    "params" JSONB,
    "created_by_job_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content"."asset_tag" (
    "asset_id" TEXT NOT NULL,
    "tag_id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_tag_pkey" PRIMARY KEY ("asset_id","tag_id")
);

-- CreateTable
CREATE TABLE "content"."job" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" "content"."job_status" NOT NULL DEFAULT 'queued',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "asset_id" TEXT,
    "input" JSONB,
    "output" JSONB,
    "error" JSONB,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "parent_run_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "job_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "project_organization_order_idx" ON "content"."project"("organization_id", "sort_order", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "project_organization_name_unique" ON "content"."project"("organization_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "tag_organization_name_unique" ON "content"."tag"("organization_id", "name");

-- CreateIndex
CREATE INDEX "asset_organization_created_idx" ON "content"."asset"("organization_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "asset_organization_type_idx" ON "content"."asset"("organization_id", "type", "created_at" DESC);

-- CreateIndex
CREATE INDEX "asset_organization_project_idx" ON "content"."asset"("organization_id", "project_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "asset_version_asset_idx" ON "content"."asset_version"("asset_id", "created_at");

-- CreateIndex
CREATE INDEX "asset_version_organization_idx" ON "content"."asset_version"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "asset_version_storage_key_unique" ON "content"."asset_version"("storage_key");

-- CreateIndex
CREATE INDEX "asset_tag_tag_idx" ON "content"."asset_tag"("tag_id");

-- CreateIndex
CREATE INDEX "asset_tag_organization_idx" ON "content"."asset_tag"("organization_id");

-- CreateIndex
CREATE INDEX "job_organization_created_idx" ON "content"."job"("organization_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "job_organization_status_idx" ON "content"."job"("organization_id", "status");

-- CreateIndex
CREATE INDEX "job_asset_idx" ON "content"."job"("asset_id");

-- AddForeignKey
ALTER TABLE "content"."project" ADD CONSTRAINT "project_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content"."project" ADD CONSTRAINT "project_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content"."tag" ADD CONSTRAINT "tag_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content"."tag" ADD CONSTRAINT "tag_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content"."asset" ADD CONSTRAINT "asset_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content"."asset" ADD CONSTRAINT "asset_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content"."asset" ADD CONSTRAINT "asset_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "content"."project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content"."asset_version" ADD CONSTRAINT "asset_version_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "content"."asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content"."asset_tag" ADD CONSTRAINT "asset_tag_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "content"."asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content"."asset_tag" ADD CONSTRAINT "asset_tag_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "content"."tag"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content"."job" ADD CONSTRAINT "job_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content"."job" ADD CONSTRAINT "job_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content"."job" ADD CONSTRAINT "job_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "content"."asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Prisma cannot express CHECK constraints; keep these in SQL.
ALTER TABLE "content"."job" ADD CONSTRAINT "job_progress_range_check" CHECK ("progress" BETWEEN 0 AND 100);
ALTER TABLE "content"."job" ADD CONSTRAINT "job_attempts_non_negative_check" CHECK ("attempts" >= 0);
ALTER TABLE "content"."asset" ADD CONSTRAINT "asset_size_non_negative_check" CHECK ("size_bytes" >= 0);
ALTER TABLE "content"."asset_version" ADD CONSTRAINT "asset_version_size_non_negative_check" CHECK ("size_bytes" >= 0);
