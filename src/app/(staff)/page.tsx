import { redirect } from "next/navigation";
import { Wordmark } from "@/components/brand";
import { FormError, FormSuccess } from "@/components/form-parts";
import { DEACTIVATED, SIGNED_OUT } from "@/lib/auth-messages";
import { safeNextPath } from "@/lib/paths";
import { getSession } from "@/lib/staff-session";
import { SignInForm } from "./sign-in-form";

export default async function StaffSignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reason?: string }>;
}) {
  const { next: rawNext, reason } = await searchParams;
  const next = safeNextPath(rawNext);

  const session = await getSession();
  if (session.status === "signed-in") {
    redirect(session.staff.mustChangePassword ? "/set-password" : (next ?? "/home"));
  }

  return (
    <main className="grid min-h-screen bg-white max-md:grid-rows-[auto_1fr] md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section
        data-testid="sign-in-panel"
        className="flex flex-col items-start justify-between gap-6 bg-gradient-to-br from-brand to-brand-deep px-6 py-6 md:px-12 md:py-12"
      >
        <Wordmark size="lg" />
        <p className="hidden max-w-xs text-white/70 md:block">
          Staff site for registrations, payments, scholarships and late submissions.
        </p>
      </section>

      <section className="flex items-start justify-center px-6 py-10 md:items-center">
        <div className="w-full max-w-80 space-y-5">
          <h1 className="text-20 font-semibold">Staff sign in</h1>
          {reason === "deactivated" && <FormError message={DEACTIVATED} />}
          {reason === "signed-out" && <FormSuccess message={SIGNED_OUT} />}
          <SignInForm next={next} />
          <p className="text-12 text-faint">Forgot your password? Ask a Super Admin to reset it.</p>
        </div>
      </section>
    </main>
  );
}
