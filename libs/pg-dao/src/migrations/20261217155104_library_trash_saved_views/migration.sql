-- AlterTable
ALTER TABLE "content"."asset" ADD COLUMN     "content_hash" TEXT,
ADD COLUMN     "deleted_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "content"."saved_view" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "filter" JSONB NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "saved_view_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "saved_view_owner_order_idx" ON "content"."saved_view"("organization_id", "user_id", "sort_order", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "saved_view_owner_name_unique" ON "content"."saved_view"("organization_id", "user_id", "name");

-- CreateIndex
CREATE INDEX "asset_organization_hash_idx" ON "content"."asset"("organization_id", "content_hash");

-- CreateIndex
CREATE INDEX "asset_deleted_idx" ON "content"."asset"("deleted_at");

-- AddForeignKey
ALTER TABLE "content"."saved_view" ADD CONSTRAINT "saved_view_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content"."saved_view" ADD CONSTRAINT "saved_view_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
