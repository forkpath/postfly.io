-- AlterTable
ALTER TABLE "content"."asset" ADD COLUMN     "duplicate_of_id" TEXT;

-- AddForeignKey
ALTER TABLE "content"."asset" ADD CONSTRAINT "asset_duplicate_of_id_fkey" FOREIGN KEY ("duplicate_of_id") REFERENCES "content"."asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
