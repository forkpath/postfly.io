-- CreateEnum
CREATE TYPE "content"."doc_role" AS ENUM ('owner', 'editor', 'viewer');

-- CreateEnum
CREATE TYPE "content"."doc_workspace_role" AS ENUM ('editor', 'viewer');

-- CreateTable
CREATE TABLE "content"."doc" (
    "asset_id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "workspace_role" "content"."doc_workspace_role" NOT NULL DEFAULT 'editor',
    "word_count" INTEGER NOT NULL DEFAULT 0,
    "content_updated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "doc_pkey" PRIMARY KEY ("asset_id")
);

-- CreateTable
CREATE TABLE "content"."doc_member" (
    "doc_id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" "content"."doc_role" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "doc_member_pkey" PRIMARY KEY ("doc_id","user_id")
);

-- CreateIndex
CREATE INDEX "doc_organization_updated_idx" ON "content"."doc"("organization_id", "updated_at" DESC);

-- CreateIndex
CREATE INDEX "doc_member_organization_user_idx" ON "content"."doc_member"("organization_id", "user_id");

-- AddForeignKey
ALTER TABLE "content"."doc" ADD CONSTRAINT "doc_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "content"."asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content"."doc" ADD CONSTRAINT "doc_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content"."doc_member" ADD CONSTRAINT "doc_member_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "content"."doc"("asset_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content"."doc_member" ADD CONSTRAINT "doc_member_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content"."doc_member" ADD CONSTRAINT "doc_member_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
