import { describe, expect, it } from "vitest";
import { staffEditProblem } from "@/lib/staff-rules";

const superA = { id: "a", role: "SUPER_ADMIN" as const, active: true };
const superB = { id: "b", role: "SUPER_ADMIN" as const, active: true };
const teacher = { id: "t", role: "TEACHER" as const, active: true };
const admin = { id: "ad", role: "ADMIN" as const, active: true };

describe("staff account change rules", () => {
  it("lets a Super Admin change someone else's role or deactivate them", () => {
    expect(staffEditProblem(superA, teacher, { role: "ADMIN" }, 1)).toBeNull();
    expect(staffEditProblem(superA, teacher, { active: false }, 1)).toBeNull();
  });

  it("refuses anyone who isn't an active Super Admin", () => {
    expect(staffEditProblem(admin, teacher, { role: "ASSISTANT" }, 1)).toMatch(/Only a Super Admin/);
    expect(staffEditProblem({ ...superA, active: false }, teacher, { active: false }, 1)).toMatch(
      /Only a Super Admin/,
    );
  });

  it("stops a Super Admin changing their own role", () => {
    expect(staffEditProblem(superA, superA, { role: "ADMIN" }, 2)).toMatch(/own role/);
  });

  it("stops a Super Admin deactivating themselves", () => {
    expect(staffEditProblem(superA, superA, { active: false }, 2)).toMatch(/deactivate yourself/);
  });

  it("allows saving your own record when the role stays the same", () => {
    expect(staffEditProblem(superA, superA, { role: "SUPER_ADMIN" }, 1)).toBeNull();
  });

  it("protects the last active Super Admin from demotion and deactivation", () => {
    const other = { ...superB };
    expect(staffEditProblem(superA, other, { role: "ADMIN" }, 1)).toMatch(/last active Super Admin/);
    expect(staffEditProblem(superA, other, { active: false }, 1)).toMatch(/last active Super Admin/);
  });

  it("allows demoting a Super Admin while another active one remains", () => {
    expect(staffEditProblem(superA, superB, { role: "ADMIN" }, 2)).toBeNull();
    expect(staffEditProblem(superA, superB, { active: false }, 2)).toBeNull();
  });

  it("allows reactivating a deactivated Super Admin", () => {
    expect(staffEditProblem(superA, { ...superB, active: false }, { active: true }, 1)).toBeNull();
  });
});
