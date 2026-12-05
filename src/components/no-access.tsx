import { Lock } from "lucide-react";
import { StaffLink } from "@/components/staff-link";
import { NO_ACCESS } from "@/lib/auth-messages";

export function NoAccess() {
  return (
    <section className="mx-auto flex max-w-sm flex-col items-center gap-2 py-16 text-center">
      <span className="mb-1 flex size-9 items-center justify-center rounded-lg border border-line bg-canvas">
        <Lock aria-hidden className="size-4 text-muted" strokeWidth={1.75} />
      </span>
      <h1 className="text-15 font-semibold">{NO_ACCESS}</h1>
      <p className="text-muted">Your role doesn&apos;t include this section. If you need it, ask a Super Admin.</p>
      <StaffLink href="/home" className="mt-2 font-medium text-brand underline decoration-line underline-offset-4 hover:decoration-brand">
        Back to home
      </StaffLink>
    </section>
  );
}
