import { describe, expect, it } from "vitest";
import { db } from "./helpers";

// Browsers never talk to the database. These checks cover every table,
// including ones added by future migrations.
describe("database lockdown", () => {
  it("every app table has row level security switched on", async () => {
    const rows = await db.$queryRaw<{ relname: string }[]>`
      select c.relname from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and c.relname <> '_prisma_migrations' and not c.relrowsecurity`;
    expect(rows.map((r) => r.relname)).toEqual([]);
  });

  it("the public browser roles have no access to any table", async () => {
    const rows = await db.$queryRaw<{ grantee: string; table_name: string; privilege_type: string }[]>`
      select grantee, table_name, privilege_type from information_schema.role_table_grants
      where table_schema = 'public' and grantee in ('anon', 'authenticated')`;
    expect(rows).toEqual([]);
  });

  it("includes the audit history table", async () => {
    const rows = await db.$queryRaw<{ relrowsecurity: boolean }[]>`
      select relrowsecurity from pg_class where relname = 'AuditEntry'`;
    expect(rows).toEqual([{ relrowsecurity: true }]);
  });
});
