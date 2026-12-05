import { StaffLink } from "@/components/staff-link";
import { NO_ACCESS } from "@/lib/auth-messages";

export function NoAccess() {
  return (
    <section className="space-y-3">
      <h1 className="text-2xl font-semibold">{NO_ACCESS}</h1>
      <p className="text-muted">Your role doesn&apos;t include this section. If you need it, ask a Super Admin.</p>
      <StaffLink href="/home" className="inline-block font-medium text-brand underline underline-offset-4">
        Back to staff home
      </StaffLink>
    </section>
  );
}
