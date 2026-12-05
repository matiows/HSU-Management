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
    <main className="grid min-h-screen md:grid-cols-[1.1fr_1fr]">
      <section className="flex flex-col justify-between gap-10 bg-gradient-to-br from-brand to-brand-deep px-6 py-10 md:px-14 md:py-16">
        <Wordmark size="lg" />
        <p className="max-w-sm text-white/75">
          Staff site for registrations, payments, scholarships and late submissions.
        </p>
      </section>

      <section className="flex items-center justify-center px-6 py-10">
        <div className="w-full max-w-sm space-y-6">
          <h1 className="text-2xl font-semibold">Staff sign in</h1>
          {reason === "deactivated" && <FormError message={DEACTIVATED} />}
          {reason === "signed-out" && <FormSuccess message={SIGNED_OUT} />}
          <SignInForm next={next} />
        </div>
      </section>
    </main>
  );
}
