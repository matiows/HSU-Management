import { BrandMark } from "@/components/brand";

// Placeholder: real sign-in arrives in Slice 1.
export default function StaffSignInPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-4">
      <div className="space-y-2">
        <BrandMark name="HSU" />
        <h1 className="text-2xl font-semibold">Staff sign in</h1>
        <p className="text-sm text-muted">Sign-in is not available yet.</p>
      </div>
      <form className="space-y-4">
        <label className="block space-y-1">
          <span className="text-sm font-medium">Email</span>
          <input
            type="email"
            disabled
            className="w-full rounded border border-border px-3 py-2"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium">Password</span>
          <input
            type="password"
            disabled
            className="w-full rounded border border-border px-3 py-2"
          />
        </label>
        <button
          type="submit"
          disabled
          className="w-full rounded bg-brand px-3 py-2 font-medium text-brand-foreground opacity-50"
        >
          Sign in
        </button>
      </form>
    </main>
  );
}
