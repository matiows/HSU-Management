-- CreateTable
CREATE TABLE "AuditEntry" (
    "id" TEXT NOT NULL,
    "staffUserId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AuditEntry_entityType_entityId_idx" ON "AuditEntry"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditEntry_staffUserId_idx" ON "AuditEntry"("staffUserId");

-- CreateIndex
CREATE INDEX "AuditEntry_createdAt_idx" ON "AuditEntry"("createdAt");

-- AddForeignKey
ALTER TABLE "AuditEntry" ADD CONSTRAINT "AuditEntry_staffUserId_fkey" FOREIGN KEY ("staffUserId") REFERENCES "StaffUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Same lockdown as every other table: browsers have no access.
ALTER TABLE "AuditEntry" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "AuditEntry" FROM anon, authenticated;

-- Audit entries are add-only, even for the app's own database role.
CREATE FUNCTION public.audit_entry_reject_change() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'AuditEntry rows are add-only; % is not allowed', TG_OP;
END;
$$;

REVOKE ALL ON FUNCTION public.audit_entry_reject_change() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER audit_entry_add_only
  BEFORE UPDATE OR DELETE ON "AuditEntry"
  FOR EACH ROW EXECUTE FUNCTION public.audit_entry_reject_change();
