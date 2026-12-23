-- Guest sign-in is gone on every platform, so nothing reads or writes this flag any more.
-- Accounts a guest session created keep their rows; nobody can sign in to them again.
ALTER TABLE "user" DROP COLUMN "is_anonymous";
