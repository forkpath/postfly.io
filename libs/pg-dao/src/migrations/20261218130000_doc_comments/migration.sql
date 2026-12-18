-- CreateEnum
CREATE TYPE "content"."doc_comment_status" AS ENUM ('open', 'resolved');

-- CreateTable
CREATE TABLE "content"."doc_comment_thread" (
    "id" TEXT NOT NULL,
    "doc_id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "quote" TEXT NOT NULL,
    "status" "content"."doc_comment_status" NOT NULL DEFAULT 'open',
    "resolved_by" TEXT,
    "resolved_at" TIMESTAMP(3),
    "detached_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "doc_comment_thread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content"."doc_comment" (
    "id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "doc_comment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "doc_comment_thread_doc_idx" ON "content"."doc_comment_thread"("organization_id", "doc_id", "created_at");

-- CreateIndex
CREATE INDEX "doc_comment_thread_created_idx" ON "content"."doc_comment"("thread_id", "created_at");

-- AddForeignKey
ALTER TABLE "content"."doc_comment_thread" ADD CONSTRAINT "doc_comment_thread_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "content"."doc"("asset_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content"."doc_comment" ADD CONSTRAINT "doc_comment_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "content"."doc_comment_thread"("id") ON DELETE CASCADE ON UPDATE CASCADE;
