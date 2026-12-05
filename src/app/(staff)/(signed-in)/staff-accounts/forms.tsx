"use client";

import type { StaffRole } from "@prisma/client";
import { useActionState } from "react";
import {
  ConfirmSubmit,
  Field,
  FormError,
  FormSuccess,
  SubmitButton,
  TemporaryPassword,
  inputClass,
} from "@/components/form-parts";
import { changeActive, createStaff, resetPassword, updateStaff } from "./actions";

type RoleOption = { value: StaffRole; label: string };

export function CreateStaffForm({ roles }: { roles: RoleOption[] }) {
  const [state, action] = useActionState(createStaff, undefined);
  return (
    <div className="space-y-4">
      {state?.created && (
        <TemporaryPassword
          intro={`Account created for ${state.created.name}. Give them this temporary password:`}
          password={state.created.temporaryPassword}
        />
      )}
      <form action={action} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end" key={state?.created?.temporaryPassword}>
        <div className="sm:col-span-4">
          <FormError message={state?.error} />
        </div>
        <Field label="Name">
          <input name="name" required defaultValue={state?.values?.name} className={inputClass} />
        </Field>
        <Field label="Email">
          <input name="email" type="email" required defaultValue={state?.values?.email} className={inputClass} />
        </Field>
        <Field label="Role">
          <select name="role" required defaultValue={state?.values?.role ?? ""} className={inputClass}>
            <option value="" disabled>
              Choose…
            </option>
            {roles.map((role) => (
              <option key={role.value} value={role.value}>
                {role.label}
              </option>
            ))}
          </select>
        </Field>
        <SubmitButton pendingText="Creating…">Create account</SubmitButton>
      </form>
    </div>
  );
}

export function EditStaffForm({
  staffId,
  initial,
  roles,
  isSelf,
}: {
  staffId: string;
  initial: { name: string; email: string; role: StaffRole };
  roles: RoleOption[];
  isSelf: boolean;
}) {
  const [state, action] = useActionState(updateStaff.bind(null, staffId), undefined);
  const values = state?.values ?? initial;
  return (
    <form action={action} className="max-w-md space-y-4">
      <FormError message={state?.error} />
      <FormSuccess message={state?.message} />
      <Field label="Name">
        <input name="name" required defaultValue={values.name} className={inputClass} />
      </Field>
      <Field label="Email" hint="They sign in with this address.">
        <input name="email" type="email" required defaultValue={values.email} className={inputClass} />
      </Field>
      <Field label="Role" hint={isSelf ? "You can't change your own role. Ask another Super Admin." : undefined}>
        {isSelf && <input type="hidden" name="role" value={initial.role} />}
        <select name="role" defaultValue={values.role} disabled={isSelf} className={inputClass}>
          {roles.map((role) => (
            <option key={role.value} value={role.value}>
              {role.label}
            </option>
          ))}
        </select>
      </Field>
      <SubmitButton pendingText="Saving…">Save changes</SubmitButton>
    </form>
  );
}

export function ActiveSwitch({ staffId, name, active }: { staffId: string; name: string; active: boolean }) {
  const [state, action] = useActionState(changeActive.bind(null, staffId, !active), undefined);
  return (
    <form action={action} className="space-y-3">
      <FormError message={state?.error} />
      <FormSuccess message={state?.message} />
      <p className="text-sm text-muted">
        {active
          ? "A deactivated account can't sign in. Its history is kept, and you can reactivate it later."
          : "This account is deactivated and can't sign in."}
      </p>
      {active ? (
        <ConfirmSubmit
          variant="danger"
          title={`Deactivate ${name}?`}
          body="They'll be signed out and can't sign in until a Super Admin reactivates the account. Their history is kept."
          confirmText="Deactivate"
        >
          Deactivate account
        </ConfirmSubmit>
      ) : (
        <SubmitButton variant="secondary" pendingText="Saving…">
          Reactivate account
        </SubmitButton>
      )}
    </form>
  );
}

export function ResetPasswordForm({ staffId, name }: { staffId: string; name: string }) {
  const [state, action] = useActionState(resetPassword.bind(null, staffId), undefined);
  return (
    <form action={action} className="space-y-3">
      <FormError message={state?.error} />
      {state?.temporaryPassword ? (
        <TemporaryPassword
          intro={`New temporary password for ${name}. Their old password no longer works.`}
          password={state.temporaryPassword}
        />
      ) : (
        <p className="text-sm text-muted">
          Gives them a new temporary password. They&apos;ll choose their own at their next sign-in.
        </p>
      )}
      <ConfirmSubmit
        title={`Reset ${name}'s password?`}
        body="Their current password stops working right away and they're signed out everywhere. You'll get a new temporary password to give them."
        confirmText="Reset"
      >
        Reset password
      </ConfirmSubmit>
    </form>
  );
}
