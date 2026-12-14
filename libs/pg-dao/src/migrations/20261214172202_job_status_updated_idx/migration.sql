-- CreateIndex
CREATE INDEX "job_status_updated_idx" ON "content"."job"("status", "updated_at");
